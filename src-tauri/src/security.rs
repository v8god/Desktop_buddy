use rfd::FileDialog;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    env,
    fs,
    io::{BufRead, BufReader},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State};

const SECURITY_DATABASE_FILE: &str = "desktop-buddy-security.sqlite3";
const MAX_AUDIT_EVENTS: usize = 2_000;
const MAX_PROCESS_OUTPUT_BYTES: usize = 2 * 1024 * 1024;
const MIN_PROCESS_TIMEOUT_MS: u64 = 1_000;
const MAX_PROCESS_TIMEOUT_MS: u64 = 30 * 60_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecurityAuditEvent {
    pub id: String,
    pub at: i64,
    pub category: String,
    pub action: String,
    pub outcome: String,
    pub agent_id: Option<String>,
    pub run_id: Option<String>,
    pub detail: String,
    pub metadata: Option<Value>,
    pub sequence: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmergencyStopRecord {
    pub engaged: bool,
    pub reason: Option<String>,
    pub engaged_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecuritySnapshot {
    pub audit_events: Vec<SecurityAuditEvent>,
    pub emergency_stop: EmergencyStopRecord,
    pub database_path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestrictedProcessRequest {
    pub run_id: String,
    pub executable: String,
    #[serde(default)]
    pub args: Vec<String>,
    pub cwd: Option<String>,
    #[serde(default)]
    pub allowed_paths: Vec<String>,
    pub timeout_ms: u64,
    pub agent_id: Option<String>,
    pub task_label: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestrictedProcessSnapshot {
    pub run_id: String,
    pub status: String,
    pub executable: String,
    pub args: Vec<String>,
    pub cwd: Option<String>,
    pub stdout: String,
    pub stderr: String,
    pub exit_code: Option<i32>,
    pub started_at: i64,
    pub finished_at: Option<i64>,
    pub error: Option<String>,
    pub timed_out: bool,
    pub cancelled: bool,
}

#[derive(Clone)]
struct RestrictedProcessEntry {
    snapshot: Arc<Mutex<RestrictedProcessSnapshot>>,
    child: Arc<Mutex<Option<Child>>>,
}

pub struct SecurityState {
    emergency: Arc<Mutex<EmergencyStopRecord>>,
    processes: Arc<Mutex<HashMap<String, RestrictedProcessEntry>>>,
}

impl SecurityState {
    pub fn load(app: &AppHandle) -> Result<Self, String> {
        let connection = open_database(app)?;
        let emergency = read_emergency(&connection)?;
        Ok(Self {
            emergency: Arc::new(Mutex::new(emergency)),
            processes: Arc::new(Mutex::new(HashMap::new())),
        })
    }

    pub fn emergency_state(&self) -> EmergencyStopRecord {
        self.emergency
            .lock()
            .map(|state| state.clone())
            .unwrap_or(EmergencyStopRecord {
                engaged: true,
                reason: Some("Security state lock failed; agent execution is blocked.".to_string()),
                engaged_at: Some(now_millis()),
            })
    }
}

fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

fn security_root(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Unable to resolve Desktop Buddy security directory: {error}"))?
        .join("security");
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Unable to create Desktop Buddy security directory: {error}"))?;
    Ok(directory)
}

fn database_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(security_root(app)?.join(SECURITY_DATABASE_FILE))
}

fn open_database(app: &AppHandle) -> Result<Connection, String> {
    let path = database_path(app)?;
    let connection = Connection::open(path)
        .map_err(|error| format!("Unable to open Desktop Buddy security database: {error}"))?;
    connection
        .execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = FULL;
             CREATE TABLE IF NOT EXISTS security_audit (
               sequence INTEGER PRIMARY KEY AUTOINCREMENT,
               id TEXT NOT NULL UNIQUE,
               at INTEGER NOT NULL,
               category TEXT NOT NULL,
               action TEXT NOT NULL,
               outcome TEXT NOT NULL,
               agent_id TEXT,
               run_id TEXT,
               detail TEXT NOT NULL,
               metadata_json TEXT NOT NULL DEFAULT '{}'
             );
             CREATE INDEX IF NOT EXISTS security_audit_at ON security_audit(at DESC, sequence DESC);
             CREATE TABLE IF NOT EXISTS emergency_stop (
               singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
               engaged INTEGER NOT NULL DEFAULT 0,
               reason TEXT,
               engaged_at INTEGER
             );
             INSERT OR IGNORE INTO emergency_stop(singleton, engaged, reason, engaged_at)
             VALUES(1, 0, NULL, NULL);",
        )
        .map_err(|error| format!("Unable to initialize Desktop Buddy security database: {error}"))?;
    Ok(connection)
}

fn read_emergency(connection: &Connection) -> Result<EmergencyStopRecord, String> {
    connection
        .query_row(
            "SELECT engaged, reason, engaged_at FROM emergency_stop WHERE singleton = 1",
            [],
            |row| {
                let engaged: i64 = row.get(0)?;
                Ok(EmergencyStopRecord {
                    engaged: engaged != 0,
                    reason: row.get(1)?,
                    engaged_at: row.get(2)?,
                })
            },
        )
        .map_err(|error| format!("Unable to read emergency-stop state: {error}"))
}

fn write_emergency(app: &AppHandle, record: &EmergencyStopRecord) -> Result<(), String> {
    let connection = open_database(app)?;
    connection
        .execute(
            "UPDATE emergency_stop SET engaged = ?1, reason = ?2, engaged_at = ?3 WHERE singleton = 1",
            params![record.engaged as i64, record.reason.as_deref(), record.engaged_at],
        )
        .map_err(|error| format!("Unable to persist emergency-stop state: {error}"))?;
    Ok(())
}

fn append_audit_internal(app: &AppHandle, mut event: SecurityAuditEvent) -> Result<SecurityAuditEvent, String> {
    event.detail = event.detail.chars().take(8_000).collect();
    let metadata_json = event
        .metadata
        .as_ref()
        .map(|value| value.to_string())
        .unwrap_or_else(|| "{}".to_string());
    let connection = open_database(app)?;
    connection
        .execute(
            "INSERT OR IGNORE INTO security_audit
             (id, at, category, action, outcome, agent_id, run_id, detail, metadata_json)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                event.id,
                event.at,
                event.category,
                event.action,
                event.outcome,
                event.agent_id,
                event.run_id,
                event.detail,
                metadata_json,
            ],
        )
        .map_err(|error| format!("Unable to append security audit event: {error}"))?;
    event.sequence = connection
        .query_row(
            "SELECT sequence FROM security_audit WHERE id = ?1",
            [event.id.as_str()],
            |row| row.get::<_, i64>(0),
        )
        .optional()
        .map_err(|error| format!("Unable to read security audit sequence: {error}"))?;
    connection
        .execute(
            "DELETE FROM security_audit WHERE sequence NOT IN
             (SELECT sequence FROM security_audit ORDER BY sequence DESC LIMIT ?1)",
            [MAX_AUDIT_EVENTS as i64],
        )
        .ok();
    Ok(event)
}

fn list_audit_internal(app: &AppHandle, limit: usize) -> Result<Vec<SecurityAuditEvent>, String> {
    let connection = open_database(app)?;
    let mut statement = connection
        .prepare(
            "SELECT sequence, id, at, category, action, outcome, agent_id, run_id, detail, metadata_json
             FROM security_audit ORDER BY sequence DESC LIMIT ?1",
        )
        .map_err(|error| format!("Unable to prepare security-audit query: {error}"))?;
    let rows = statement
        .query_map([limit.clamp(1, MAX_AUDIT_EVENTS) as i64], |row| {
            let metadata_json: String = row.get(9)?;
            Ok(SecurityAuditEvent {
                sequence: Some(row.get(0)?),
                id: row.get(1)?,
                at: row.get(2)?,
                category: row.get(3)?,
                action: row.get(4)?,
                outcome: row.get(5)?,
                agent_id: row.get(6)?,
                run_id: row.get(7)?,
                detail: row.get(8)?,
                metadata: serde_json::from_str(&metadata_json).ok(),
            })
        })
        .map_err(|error| format!("Unable to query security audit: {error}"))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("Unable to read security audit: {error}"))
}

#[tauri::command]
pub fn security_initialize(
    app: AppHandle,
    state: State<'_, SecurityState>,
) -> Result<SecuritySnapshot, String> {
    let path = database_path(&app)?;
    let events = list_audit_internal(&app, 500)?;
    Ok(SecuritySnapshot {
        audit_events: events,
        emergency_stop: state.emergency_state(),
        database_path: path.display().to_string(),
    })
}

#[tauri::command]
pub fn security_append_audit(
    app: AppHandle,
    input: SecurityAuditEvent,
) -> Result<SecurityAuditEvent, String> {
    append_audit_internal(&app, input)
}

#[tauri::command]
pub fn security_list_audit(
    app: AppHandle,
    limit: Option<u32>,
) -> Result<Vec<SecurityAuditEvent>, String> {
    list_audit_internal(&app, limit.unwrap_or(500) as usize)
}

#[tauri::command]
pub fn security_clear_audit(app: AppHandle) -> Result<(), String> {
    let connection = open_database(&app)?;
    connection
        .execute("DELETE FROM security_audit", [])
        .map_err(|error| format!("Unable to clear security audit: {error}"))?;
    Ok(())
}

#[tauri::command]
pub fn security_get_emergency_stop(state: State<'_, SecurityState>) -> EmergencyStopRecord {
    state.emergency_state()
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetEmergencyInput {
    pub engaged: bool,
    pub reason: Option<String>,
    pub source: Option<String>,
}

#[tauri::command]
pub fn security_set_emergency_stop(
    app: AppHandle,
    state: State<'_, SecurityState>,
    input: SetEmergencyInput,
) -> Result<EmergencyStopRecord, String> {
    set_emergency_stop_internal(&app, state.inner(), input.engaged, input.reason, input.source)
}

pub fn set_emergency_stop_internal(
    app: &AppHandle,
    state: &SecurityState,
    engaged: bool,
    reason: Option<String>,
    source: Option<String>,
) -> Result<EmergencyStopRecord, String> {
    let record = if engaged {
        EmergencyStopRecord {
            engaged: true,
            reason: Some(reason.unwrap_or_else(|| "Emergency stop engaged by user.".to_string())),
            engaged_at: Some(now_millis()),
        }
    } else {
        EmergencyStopRecord { engaged: false, reason: None, engaged_at: None }
    };
    if let Ok(mut guard) = state.emergency.lock() {
        *guard = record.clone();
    }
    write_emergency(app, &record)?;
    if engaged {
        cancel_all_processes(state, "Emergency stop engaged.");
    }
    let source_label = source.unwrap_or_else(|| "frontend".to_string());
    append_audit_internal(app, SecurityAuditEvent {
        id: format!("security-audit-{}", uuid::Uuid::new_v4()),
        at: now_millis(),
        category: "emergency-stop".to_string(),
        action: if engaged { "emergency-stop-engaged" } else { "emergency-stop-reset" }.to_string(),
        outcome: if engaged { "cancelled" } else { "completed" }.to_string(),
        agent_id: None,
        run_id: None,
        detail: if engaged {
            format!("{} Source: {}.", record.reason.clone().unwrap_or_default(), source_label)
        } else {
            format!("Emergency stop reset. Source: {}.", source_label)
        },
        metadata: Some(serde_json::json!({ "source": source_label })),
        sequence: None,
    })?;
    let _ = app.emit("desktop-buddy-emergency-stop", record.clone());
    Ok(record)
}

#[tauri::command]
pub fn security_pick_folder(initial_directory: Option<String>) -> Result<Option<String>, String> {
    let mut dialog = FileDialog::new().set_title("Select an approved Desktop Buddy folder");
    if let Some(directory) = initial_directory {
        let path = PathBuf::from(directory);
        if path.exists() {
            dialog = dialog.set_directory(path);
        }
    }
    Ok(dialog.pick_folder().map(|path| path.display().to_string()))
}

#[tauri::command]
pub fn security_normalize_domain(input: String) -> Result<String, String> {
    normalize_domain(&input)
}

fn normalize_domain(input: &str) -> Result<String, String> {
    let mut value = input.trim().to_ascii_lowercase();
    for prefix in ["https://", "http://", "wss://", "ws://"] {
        if value.starts_with(prefix) {
            value = value[prefix.len()..].to_string();
            break;
        }
    }
    value = value.split('/').next().unwrap_or("").to_string();
    if let Some((_, host)) = value.rsplit_once('@') {
        value = host.to_string();
    }
    if let Some((host, port)) = value.rsplit_once(':') {
        if !host.contains(':') && port.chars().all(|character| character.is_ascii_digit()) {
            value = host.to_string();
        }
    }
    value = value.trim_matches('.').to_string();
    if value.is_empty() || value.len() > 253 {
        return Err("Enter a valid domain name.".to_string());
    }
    let labels: Vec<&str> = value.split('.').collect();
    if labels.len() < 2 || labels.iter().any(|label| {
        label.is_empty()
            || label.len() > 63
            || label.starts_with('-')
            || label.ends_with('-')
            || !label.chars().all(|character| character.is_ascii_alphanumeric() || character == '-')
    }) {
        return Err("Enter a valid domain such as example.com.".to_string());
    }
    Ok(value)
}

#[tauri::command]
pub fn security_process_start(
    app: AppHandle,
    state: State<'_, SecurityState>,
    input: RestrictedProcessRequest,
) -> Result<RestrictedProcessSnapshot, String> {
    if state.emergency_state().engaged {
        return Err("Emergency stop is active; restricted processes are blocked.".to_string());
    }
    let validated = validate_process_request(input)?;
    let run_id = validated.run_id.clone();
    if state
        .processes
        .lock()
        .map_err(|_| "Restricted-process registry lock failed.".to_string())?
        .contains_key(&run_id)
    {
        return Err(format!("Restricted process {run_id} already exists."));
    }

    let started_at = now_millis();
    let mut command = Command::new(&validated.executable);
    command
        .args(&validated.args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env_clear();
    if let Some(cwd) = &validated.cwd {
        command.current_dir(cwd);
    }
    copy_safe_environment(&mut command);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let mut child = command
        .spawn()
        .map_err(|error| format!("Unable to start restricted process: {error}"))?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let snapshot = Arc::new(Mutex::new(RestrictedProcessSnapshot {
        run_id: run_id.clone(),
        status: "running".to_string(),
        executable: validated.executable.clone(),
        args: validated.args.clone(),
        cwd: validated.cwd.as_ref().map(|path| path.display().to_string()),
        stdout: String::new(),
        stderr: String::new(),
        exit_code: None,
        started_at,
        finished_at: None,
        error: None,
        timed_out: false,
        cancelled: false,
    }));
    let child_slot = Arc::new(Mutex::new(Some(child)));
    let entry = RestrictedProcessEntry { snapshot: snapshot.clone(), child: child_slot.clone() };
    state
        .processes
        .lock()
        .map_err(|_| "Restricted-process registry lock failed.".to_string())?
        .insert(run_id.clone(), entry);

    if let Some(stdout) = stdout {
        spawn_output_reader(stdout, snapshot.clone(), true);
    }
    if let Some(stderr) = stderr {
        spawn_output_reader(stderr, snapshot.clone(), false);
    }

    let _ = append_audit_internal(&app, SecurityAuditEvent {
        id: format!("security-audit-{}", uuid::Uuid::new_v4()),
        at: started_at,
        category: "sandbox".to_string(),
        action: "restricted-process-started".to_string(),
        outcome: "started".to_string(),
        agent_id: validated.agent_id.clone(),
        run_id: Some(run_id.clone()),
        detail: format!("Restricted process started: {} {}", validated.executable, validated.args.join(" ")),
        metadata: Some(serde_json::json!({
            "cwd": validated.cwd.as_ref().map(|path| path.display().to_string()),
            "timeoutMs": validated.timeout_ms,
            "taskLabel": validated.task_label,
        })),
        sequence: None,
    });

    let state_processes = state.processes.clone();
    let state_emergency = state.emergency.clone();
    let app_for_thread = app.clone();
    let snapshot_for_thread = snapshot.clone();
    let timeout_ms = validated.timeout_ms;
    thread::spawn(move || {
        let started = Instant::now();
        loop {
            thread::sleep(Duration::from_millis(60));
            let emergency = state_emergency.lock().map(|item| item.engaged).unwrap_or(true);
            let timed_out = started.elapsed() >= Duration::from_millis(timeout_ms);
            let mut finished = false;
            let mut exit_code = None;
            let mut error = None;
            if let Ok(mut guard) = child_slot.lock() {
                if let Some(child) = guard.as_mut() {
                    if emergency || timed_out {
                        let pid = child.id();
                        kill_process_tree(pid);
                        let _ = child.kill();
                        let _ = child.wait();
                        finished = true;
                        error = Some(if emergency {
                            "Restricted process cancelled by emergency stop.".to_string()
                        } else {
                            "Restricted process timed out.".to_string()
                        });
                    } else {
                        match child.try_wait() {
                            Ok(Some(status)) => {
                                finished = true;
                                exit_code = status.code();
                            }
                            Ok(None) => {}
                            Err(process_error) => {
                                finished = true;
                                error = Some(format!("Unable to poll restricted process: {process_error}"));
                            }
                        }
                    }
                } else {
                    finished = true;
                }
                if finished {
                    *guard = None;
                }
            }
            if !finished {
                continue;
            }
            let previously_cancelled = snapshot_for_thread
                .lock()
                .map(|item| item.cancelled || item.status == "cancelled")
                .unwrap_or(false);
            if let Ok(mut item) = snapshot_for_thread.lock() {
                item.status = if emergency || previously_cancelled {
                    "cancelled".to_string()
                } else if timed_out {
                    "timed-out".to_string()
                } else if error.is_some() || exit_code.unwrap_or(1) != 0 {
                    "failed".to_string()
                } else {
                    "completed".to_string()
                };
                item.exit_code = exit_code;
                item.finished_at = Some(now_millis());
                item.error = error.clone();
                item.timed_out = timed_out;
                item.cancelled = emergency || previously_cancelled;
            }
            let final_snapshot = snapshot_for_thread.lock().map(|item| item.clone()).ok();
            if let Some(final_snapshot) = final_snapshot {
                let _ = append_audit_internal(&app_for_thread, SecurityAuditEvent {
                    id: format!("security-audit-{}", uuid::Uuid::new_v4()),
                    at: now_millis(),
                    category: "sandbox".to_string(),
                    action: "restricted-process-finished".to_string(),
                    outcome: match final_snapshot.status.as_str() {
                        "completed" => "completed",
                        "cancelled" => "cancelled",
                        _ => "failed",
                    }.to_string(),
                    agent_id: validated.agent_id.clone(),
                    run_id: Some(run_id.clone()),
                    detail: final_snapshot.error.clone().unwrap_or_else(|| {
                        format!("Restricted process finished with status {} and exit code {:?}.", final_snapshot.status, final_snapshot.exit_code)
                    }),
                    metadata: Some(serde_json::json!({
                        "exitCode": final_snapshot.exit_code,
                        "timedOut": final_snapshot.timed_out,
                        "cancelled": final_snapshot.cancelled,
                    })),
                    sequence: None,
                });
                let _ = app_for_thread.emit("desktop-buddy-restricted-process-updated", final_snapshot);
            }
            if let Ok(mut registry) = state_processes.lock() {
                if registry.len() > 100 {
                    registry.retain(|_, process| process.snapshot.lock().map(|item| item.status == "running").unwrap_or(false));
                }
            }
            break;
        }
    });

    let initial_snapshot = snapshot
        .lock()
        .map(|item| item.clone())
        .map_err(|_| "Restricted-process snapshot lock failed.".to_string())?;
    Ok(initial_snapshot)
}

#[tauri::command]
pub fn security_process_poll(
    state: State<'_, SecurityState>,
    run_id: String,
) -> Result<RestrictedProcessSnapshot, String> {
    let registry = state
        .processes
        .lock()
        .map_err(|_| "Restricted-process registry lock failed.".to_string())?;
    let entry = registry
        .get(&run_id)
        .ok_or_else(|| format!("Restricted process {run_id} was not found."))?;
    entry
        .snapshot
        .lock()
        .map(|item| item.clone())
        .map_err(|_| "Restricted-process snapshot lock failed.".to_string())
}

#[tauri::command]
pub fn security_process_cancel(
    app: AppHandle,
    state: State<'_, SecurityState>,
    run_id: String,
) -> Result<RestrictedProcessSnapshot, String> {
    let registry = state
        .processes
        .lock()
        .map_err(|_| "Restricted-process registry lock failed.".to_string())?;
    let entry = registry
        .get(&run_id)
        .ok_or_else(|| format!("Restricted process {run_id} was not found."))?
        .clone();
    if let Ok(mut child_guard) = entry.child.lock() {
        if let Some(child) = child_guard.as_mut() {
            let pid = child.id();
            kill_process_tree(pid);
            let _ = child.kill();
            let _ = child.wait();
        }
        *child_guard = None;
    }
    if let Ok(mut snapshot) = entry.snapshot.lock() {
        snapshot.status = "cancelled".to_string();
        snapshot.cancelled = true;
        snapshot.finished_at = Some(now_millis());
        snapshot.error = Some("Restricted process cancelled by user.".to_string());
        let result = snapshot.clone();
        drop(snapshot);
        let _ = append_audit_internal(&app, SecurityAuditEvent {
            id: format!("security-audit-{}", uuid::Uuid::new_v4()),
            at: now_millis(),
            category: "sandbox".to_string(),
            action: "restricted-process-cancelled".to_string(),
            outcome: "cancelled".to_string(),
            agent_id: None,
            run_id: Some(run_id),
            detail: "Restricted process cancelled by user.".to_string(),
            metadata: None,
            sequence: None,
        });
        let _ = app.emit("desktop-buddy-restricted-process-updated", result.clone());
        return Ok(result);
    }
    Err("Restricted-process snapshot lock failed.".to_string())
}

#[tauri::command]
pub fn security_process_list(state: State<'_, SecurityState>) -> Vec<RestrictedProcessSnapshot> {
    state
        .processes
        .lock()
        .map(|registry| {
            registry
                .values()
                .filter_map(|entry| entry.snapshot.lock().ok().map(|snapshot| snapshot.clone()))
                .collect()
        })
        .unwrap_or_default()
}

fn validate_process_request(mut input: RestrictedProcessRequest) -> Result<RestrictedProcessRequestValidated, String> {
    input.run_id = input.run_id.trim().to_string();
    if input.run_id.is_empty() || input.run_id.len() > 160 {
        return Err("Restricted process requires a valid run ID.".to_string());
    }
    let executable = input.executable.trim().to_string();
    if executable.contains('/') || executable.contains('\\') || executable.contains(':') {
        return Err("Restricted processes accept an approved executable name, not an arbitrary executable path.".to_string());
    }
    let executable_name = executable.to_ascii_lowercase();
    let allowed = [
        "node", "node.exe", "python", "python.exe", "python3", "python3.exe",
        "git", "git.exe", "cargo", "cargo.exe", "rustc", "rustc.exe",
    ];
    if !allowed.contains(&executable_name.as_str()) {
        return Err(format!("Executable {executable_name} is not in the restricted-process allowlist."));
    }
    if input.args.len() > 128 || input.args.iter().any(|arg| arg.len() > 4_096) {
        return Err("Restricted process arguments exceeded safety limits.".to_string());
    }
    if input.args.iter().any(|argument| contains_shell_operator(argument)) {
        return Err("Restricted process arguments contain shell control operators.".to_string());
    }
    let timeout_ms = input.timeout_ms.clamp(MIN_PROCESS_TIMEOUT_MS, MAX_PROCESS_TIMEOUT_MS);
    let allowed_paths = input
        .allowed_paths
        .iter()
        .map(|path| canonical_existing_path(path))
        .collect::<Result<Vec<_>, _>>()?;
    if allowed_paths.is_empty() {
        return Err("Restricted process requires at least one approved path.".to_string());
    }
    let cwd = match input.cwd.as_deref() {
        Some(value) => Some(canonical_existing_path(value)?),
        None => None,
    };
    if let Some(cwd) = &cwd {
        if !allowed_paths.iter().any(|allowed| path_covers(allowed, cwd)) {
            return Err("Working directory is outside the approved path scope.".to_string());
        }
    }
    validate_argument_profile(&executable_name, &input.args, cwd.as_deref(), &allowed_paths)?;
    Ok(RestrictedProcessRequestValidated {
        run_id: input.run_id,
        executable,
        args: input.args,
        cwd,
        timeout_ms,
        agent_id: input.agent_id,
        task_label: input.task_label,
    })
}

struct RestrictedProcessRequestValidated {
    run_id: String,
    executable: String,
    args: Vec<String>,
    cwd: Option<PathBuf>,
    timeout_ms: u64,
    agent_id: Option<String>,
    task_label: Option<String>,
}

fn validate_argument_profile(
    executable: &str,
    args: &[String],
    cwd: Option<&Path>,
    allowed_paths: &[PathBuf],
) -> Result<(), String> {
    let lowered: Vec<String> = args.iter().map(|value| value.to_ascii_lowercase()).collect();
    match executable {
        "node" | "node.exe" => {
            if lowered.iter().any(|value| matches!(value.as_str(), "-e" | "--eval" | "-p" | "--print" | "-r" | "--require" | "--import")) {
                return Err("Inline Node.js evaluation and preload flags are blocked by the restricted-process boundary.".to_string());
            }
            validate_script_argument(args, cwd, allowed_paths, &["js", "mjs", "cjs"])?;
        }
        "python" | "python.exe" | "python3" | "python3.exe" => {
            if lowered.iter().any(|value| matches!(value.as_str(), "-c" | "-m" | "-")) {
                return Err("Inline Python code, module execution, and standard-input scripts are blocked by the restricted-process boundary.".to_string());
            }
            validate_script_argument(args, cwd, allowed_paths, &["py"])?;
        }
        "git" | "git.exe" => {
            let subcommand = lowered.iter().find(|value| !value.starts_with('-')).map(String::as_str);
            let allowed = ["--version", "version", "status", "diff", "log", "show", "rev-parse"];
            if let Some(subcommand) = subcommand {
                if !allowed.contains(&subcommand) {
                    return Err(format!("Git subcommand {subcommand} is not permitted by the Delta.3 read-only process profile."));
                }
            }
        }
        "cargo" | "cargo.exe" => {
            let subcommand = lowered.iter().find(|value| !value.starts_with('-')).map(String::as_str);
            let allowed = ["--version", "version", "metadata"];
            if let Some(subcommand) = subcommand {
                if !allowed.contains(&subcommand) {
                    return Err(format!("Cargo subcommand {subcommand} is deferred to the later terminal-tool phase."));
                }
            }
        }
        "rustc" | "rustc.exe" => {
            if !args.is_empty() && !lowered.iter().all(|value| matches!(value.as_str(), "--version" | "-v" | "-vv")) {
                return Err("Delta.3 permits rustc version inspection only.".to_string());
            }
        }
        _ => return Err("Unsupported restricted-process executable profile.".to_string()),
    }
    Ok(())
}

fn validate_script_argument(
    args: &[String],
    cwd: Option<&Path>,
    allowed_paths: &[PathBuf],
    extensions: &[&str],
) -> Result<(), String> {
    let candidate = args.iter().find(|value| {
        let path = Path::new(value.as_str());
        path.extension()
            .and_then(|extension| extension.to_str())
            .map(|extension| extensions.iter().any(|allowed| extension.eq_ignore_ascii_case(allowed)))
            .unwrap_or(false)
    });
    let Some(candidate) = candidate else { return Ok(()); };
    let path = Path::new(candidate);
    let joined = if path.is_absolute() {
        path.to_path_buf()
    } else {
        cwd.ok_or_else(|| "Script execution requires an approved working directory.".to_string())?.join(path)
    };
    let canonical = fs::canonicalize(&joined)
        .map_err(|error| format!("Unable to resolve restricted script {}: {error}", joined.display()))?;
    if !allowed_paths.iter().any(|allowed| path_covers(allowed, &canonical)) {
        return Err("Script path is outside the approved path scope.".to_string());
    }
    Ok(())
}

fn canonical_existing_path(value: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(value.trim());
    if !path.exists() {
        return Err(format!("Approved path does not exist: {}", path.display()));
    }
    fs::canonicalize(&path)
        .map_err(|error| format!("Unable to resolve approved path {}: {error}", path.display()))
}

fn path_covers(granted: &Path, requested: &Path) -> bool {
    requested == granted || requested.starts_with(granted)
}

fn contains_shell_operator(value: &str) -> bool {
    ["&&", "||", "|", ";", ">", "<", "`", "$(", "${"]
        .iter()
        .any(|operator| value.contains(operator))
}

fn copy_safe_environment(command: &mut Command) {
    for key in [
        "PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "USERPROFILE",
        "APPDATA", "LOCALAPPDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "NUMBER_OF_PROCESSORS",
    ] {
        if let Ok(value) = env::var(key) {
            command.env(key, value);
        }
    }
    command.env("NO_COLOR", "1");
}

fn spawn_output_reader<R: std::io::Read + Send + 'static>(reader: R, snapshot: Arc<Mutex<RestrictedProcessSnapshot>>, stdout: bool) {
    thread::spawn(move || {
        let mut reader = BufReader::new(reader);
        let mut line = String::new();
        loop {
            line.clear();
            match reader.read_line(&mut line) {
                Ok(0) => break,
                Ok(_) => {
                    if let Ok(mut item) = snapshot.lock() {
                        let destination = if stdout { &mut item.stdout } else { &mut item.stderr };
                        if destination.len() < MAX_PROCESS_OUTPUT_BYTES {
                            let remaining = MAX_PROCESS_OUTPUT_BYTES - destination.len();
                            destination.push_str(&line.chars().take(remaining).collect::<String>());
                        }
                    }
                }
                Err(_) => break,
            }
        }
    });
}

fn cancel_all_processes(state: &SecurityState, reason: &str) {
    if let Ok(registry) = state.processes.lock() {
        for entry in registry.values() {
            if let Ok(mut child_guard) = entry.child.lock() {
                if let Some(child) = child_guard.as_mut() {
                    let pid = child.id();
                    kill_process_tree(pid);
                    let _ = child.kill();
                    let _ = child.wait();
                }
                *child_guard = None;
            }
            if let Ok(mut snapshot) = entry.snapshot.lock() {
                if snapshot.status == "running" {
                    snapshot.status = "cancelled".to_string();
                    snapshot.cancelled = true;
                    snapshot.finished_at = Some(now_millis());
                    snapshot.error = Some(reason.to_string());
                }
            }
        }
    }
}

#[cfg(target_os = "windows")]
fn kill_process_tree(pid: u32) {
    use std::os::windows::process::CommandExt;
    let mut command = Command::new("taskkill.exe");
    command
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(0x0800_0000);
    let _ = command.status();
}

#[cfg(not(target_os = "windows"))]
fn kill_process_tree(_pid: u32) {}

#[cfg(target_os = "windows")]
pub fn start_global_emergency_shortcut(app: AppHandle) {
    use std::sync::OnceLock;
    static STARTED: OnceLock<()> = OnceLock::new();
    if STARTED.set(()).is_err() {
        return;
    }
    thread::spawn(move || {
        #[link(name = "user32")]
        extern "system" {
            fn GetAsyncKeyState(virtual_key: i32) -> i16;
        }
        let mut was_down = false;
        loop {
            let ctrl = unsafe { ((GetAsyncKeyState(0x11) as u16) & 0x8000) != 0 };
            let shift = unsafe { ((GetAsyncKeyState(0x10) as u16) & 0x8000) != 0 };
            let f12 = unsafe { ((GetAsyncKeyState(0x7B) as u16) & 0x8000) != 0 };
            let down = ctrl && shift && f12;
            if down && !was_down {
                let state = app.state::<SecurityState>();
                let _ = set_emergency_stop_internal(
                    &app,
                    state.inner(),
                    true,
                    Some("Emergency stop engaged with the global Ctrl+Shift+F12 shortcut.".to_string()),
                    Some("global-shortcut".to_string()),
                );
            }
            was_down = down;
            thread::sleep(Duration::from_millis(40));
        }
    });
}

#[cfg(not(target_os = "windows"))]
pub fn start_global_emergency_shortcut(_app: AppHandle) {}
