mod ai_provider;
mod memory;
mod tasks;
mod security;
mod epsilon;

use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use ai_provider::{
    ai_provider_add_credential, ai_provider_delete_credential, ai_provider_execute,
    ai_provider_initialize, ai_provider_remove_provider, ai_provider_save_provider,
    ai_provider_snapshot, ai_provider_test, ai_provider_update_credential,
    ai_provider_reset_credential, ai_provider_update_routing, AiProviderState,
};
use memory::{
    memory_clear, memory_delete_entry, memory_entries_by_graph_keys, memory_find_by_id, memory_initialize,
    memory_list_entries, memory_open_graph, memory_open_vault, memory_related_entries,
    memory_search_entries, memory_set_pinned, memory_stats, memory_sync_vault,
    memory_upsert_entry,
};
use tasks::{
    task_append_event, task_clear_completed, task_delete, task_initialize, task_snapshot, task_upsert,
};
use security::{
    security_append_audit, security_clear_audit, security_get_emergency_stop,
    security_initialize, security_list_audit, security_normalize_domain,
    security_pick_folder, security_process_cancel, security_process_list,
    security_process_poll, security_process_start, security_set_emergency_stop,
    SecurityState,
};
use epsilon::{epsilon_get_desktop_snapshot, epsilon_read_active_window_context};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    fs::OpenOptions,
    net::{SocketAddr, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager, PhysicalPosition, WebviewWindow, WindowEvent,
};

const OVERLAY_MARGIN_LOGICAL: f64 = 24.0;

#[cfg(target_os = "windows")]
mod system_idle {
    use std::mem::size_of;

    #[repr(C)]
    struct LastInputInfo {
        cb_size: u32,
        dw_time: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetLastInputInfo(info: *mut LastInputInfo) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetTickCount() -> u32;
    }

    pub fn read_idle_ms() -> Result<u64, String> {
        let mut info = LastInputInfo {
            cb_size: size_of::<LastInputInfo>() as u32,
            dw_time: 0,
        };

        let succeeded = unsafe { GetLastInputInfo(&mut info) };
        if succeeded == 0 {
            return Err("Windows GetLastInputInfo failed".to_string());
        }

        let now = unsafe { GetTickCount() };
        Ok(now.wrapping_sub(info.dw_time) as u64)
    }
}

#[cfg(not(target_os = "windows"))]
mod system_idle {
    pub fn read_idle_ms() -> Result<u64, String> {
        Err("Native system-idle detection is currently implemented for Windows only".to_string())
    }
}


#[cfg(target_os = "windows")]
mod keyboard_activity {
    use std::{
        sync::{
            atomic::{AtomicU64, Ordering},
            OnceLock,
        },
        thread,
        time::{Duration, Instant},
    };

    static STARTED: OnceLock<()> = OnceLock::new();
    static CLOCK: OnceLock<Instant> = OnceLock::new();
    static KEY_ACTIVITY_SEQUENCE: AtomicU64 = AtomicU64::new(0);
    static LAST_NON_SPACE_ACTIVITY_MS: AtomicU64 = AtomicU64::new(0);

    #[link(name = "user32")]
    extern "system" {
        fn GetAsyncKeyState(virtual_key: i32) -> i16;
    }

    fn is_typing_key(virtual_key: u32) -> bool {
        matches!(
            virtual_key,
            0x08 | // Backspace
            0x09 | // Tab
            0x0D | // Enter
            0x20 | // Space
            0x21 | 0x22 | 0x23 | 0x24 | // Page/Home/End navigation
            0x25 | 0x26 | 0x27 | 0x28 | // Arrow keys
            0x2D | 0x2E // Insert/Delete
        ) || (0x30..=0x5A).contains(&virtual_key)
            || (0x60..=0x6F).contains(&virtual_key)
            || (0xBA..=0xE2).contains(&virtual_key)
    }

    pub fn start() {
        if STARTED.set(()).is_err() {
            return;
        }

        let _ = thread::Builder::new()
            .name("desktop-buddy-keyboard-edge-detector".to_string())
            .spawn(move || {
                let mut was_down = [false; 256];

                loop {
                    for virtual_key in 0u32..=255 {
                        if !is_typing_key(virtual_key) {
                            continue;
                        }

                        let state = unsafe { GetAsyncKeyState(virtual_key as i32) as u16 };
                        let down = (state & 0x8000) != 0;
                        let pressed_since_last_check = (state & 0x0001) != 0;
                        let index = virtual_key as usize;

                        // The high-bit edge catches ordinary held/down transitions.
                        // The low bit catches a very fast press/release that happens
                        // entirely between two polling passes. Count the press once.
                        if pressed_since_last_check || (down && !was_down[index]) {
                            KEY_ACTIVITY_SEQUENCE.fetch_add(1, Ordering::Relaxed);
                            if virtual_key != 0x20 {
                                let elapsed = CLOCK.get_or_init(Instant::now).elapsed().as_millis() as u64;
                                LAST_NON_SPACE_ACTIVITY_MS.store(elapsed.saturating_add(1), Ordering::Relaxed);
                            }
                        }

                        was_down[index] = down;
                    }

                    thread::sleep(Duration::from_millis(5));
                }
            });
    }

    pub fn sequence() -> u64 {
        KEY_ACTIVITY_SEQUENCE.load(Ordering::Relaxed)
    }

    pub fn mode() -> &'static str {
        "windows-key-edge-poll-v4-smart-ptt"
    }

    pub fn recent_non_space_activity(within_ms: u64) -> bool {
        let now = CLOCK.get_or_init(Instant::now).elapsed().as_millis() as u64;
        let last = LAST_NON_SPACE_ACTIVITY_MS.load(Ordering::Relaxed);
        last > 0 && now.saturating_add(1).saturating_sub(last) <= within_ms
    }
}

#[cfg(not(target_os = "windows"))]
mod keyboard_activity {
    pub fn start() {}

    pub fn sequence() -> u64 {
        0
    }

    pub fn mode() -> &'static str {
        "unsupported-platform"
    }

    pub fn recent_non_space_activity(_within_ms: u64) -> bool {
        false
    }
}

#[cfg(target_os = "windows")]
mod push_to_talk {
    use std::{thread, time::{Duration, Instant}};
    use tauri::{AppHandle, Emitter};

    #[link(name = "user32")]
    extern "system" {
        fn GetAsyncKeyState(virtual_key: i32) -> i16;
    }

    fn modifier_key_down() -> bool {
        [0x10, 0x11, 0x12, 0x5B, 0x5C]
            .iter()
            .any(|key| unsafe { ((GetAsyncKeyState(*key) as u16) & 0x8000) != 0 })
    }

    pub fn start(app: AppHandle) {
        let _ = thread::Builder::new()
            .name("desktop-buddy-push-to-talk".to_string())
            .spawn(move || {
                let mut was_down = false;
                let mut held_emitted = false;
                let mut gesture_suppressed = false;
                let mut pressed_at = Instant::now();

                loop {
                    let down = unsafe { ((GetAsyncKeyState(0x20) as u16) & 0x8000) != 0 };

                    if down && !was_down {
                        pressed_at = Instant::now();
                        held_emitted = false;
                        gesture_suppressed = crate::keyboard_activity::recent_non_space_activity(1_000)
                            || modifier_key_down();
                        if !gesture_suppressed {
                            let _ = app.emit("desktop-buddy-push-to-talk-space", "pressed");
                        }
                    }

                    if down && !held_emitted && pressed_at.elapsed() >= Duration::from_millis(500) {
                        if crate::keyboard_activity::recent_non_space_activity(1_000) || modifier_key_down() {
                            gesture_suppressed = true;
                        }
                        held_emitted = true;
                        if !gesture_suppressed {
                            let _ = app.emit("desktop-buddy-push-to-talk-space", "held");
                        }
                    }

                    if !down && was_down {
                        if !gesture_suppressed {
                            let _ = app.emit("desktop-buddy-push-to-talk-space", "released");
                        }
                        held_emitted = false;
                        gesture_suppressed = false;
                    }

                    was_down = down;
                    thread::sleep(Duration::from_millis(8));
                }
            });
    }
}

#[cfg(not(target_os = "windows"))]
mod push_to_talk {
    use tauri::AppHandle;
    pub fn start(_app: AppHandle) {}
}

#[cfg(target_os = "windows")]
mod native_overlay {
    use tauri::WebviewWindow;

    const GWL_EXSTYLE: i32 = -20;
    const WS_EX_TOPMOST: isize = 0x0000_0008;
    const WS_EX_TOOLWINDOW: isize = 0x0000_0080;
    const WS_EX_APPWINDOW: isize = 0x0004_0000;

    const HWND_TOPMOST: isize = -1;
    const SW_HIDE: i32 = 0;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_FRAMECHANGED: u32 = 0x0020;
    const SWP_SHOWWINDOW: u32 = 0x0040;

    #[link(name = "user32")]
    extern "system" {
        fn GetWindowLongPtrW(hwnd: isize, index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: isize, index: i32, value: isize) -> isize;
        fn SetWindowPos(
            hwnd: isize,
            insert_after: isize,
            x: i32,
            y: i32,
            width: i32,
            height: i32,
            flags: u32,
        ) -> i32;
        fn ShowWindow(hwnd: isize, command: i32) -> i32;
    }

    /**
     * Tauri's skip-taskbar flag remains the first line of defence. This native
     * style is a Windows-specific reinforcement: TOOLWINDOW keeps the overlay
     * out of the taskbar/Alt-Tab and TOPMOST keeps it above normal apps without
     * taking keyboard focus.
     */
    pub fn enforce(window: &WebviewWindow, refresh_shell: bool) -> Result<(), String> {
        let hwnd = window
            .hwnd()
            .map_err(|error| format!("Unable to read Desktop Buddy HWND: {error}"))?
            .0 as isize;

        unsafe {
            if refresh_shell {
                ShowWindow(hwnd, SW_HIDE);
            }

            let current_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let desired_style =
                (current_style | WS_EX_TOOLWINDOW | WS_EX_TOPMOST) & !WS_EX_APPWINDOW;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, desired_style);

            let mut flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED;
            if refresh_shell {
                flags |= SWP_SHOWWINDOW;
            }

            if SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, flags) == 0 {
                return Err("Windows rejected the tray-only/topmost overlay style".to_string());
            }
        }

        Ok(())
    }
}

#[cfg(not(target_os = "windows"))]
mod native_overlay {
    use tauri::WebviewWindow;

    pub fn enforce(_window: &WebviewWindow, _refresh_shell: bool) -> Result<(), String> {
        Ok(())
    }
}


#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveCustomVoiceProfileInput {
    id: String,
    name: String,
    language: String,
    gender_hint: String,
    duration_seconds: f64,
    wav_base64: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateCustomVoiceProcessingInput {
    id: String,
    processing_state: String,
    engine_id: Option<String>,
    processing_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CustomVoiceProfile {
    id: String,
    name: String,
    language: String,
    gender_hint: String,
    duration_seconds: f64,
    created_at: u64,
    updated_at: u64,
    reference_path: String,
    processing_state: String,
    processing_error: Option<String>,
    engine_id: Option<String>,
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn validate_profile_id(id: &str) -> Result<&str, String> {
    if id.len() < 3 || id.len() > 80 || !id.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_') {
        return Err("Invalid custom voice profile ID".to_string());
    }
    Ok(id)
}

fn voice_profiles_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let root = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Unable to resolve Desktop Buddy data directory: {error}"))?
        .join("voice-profiles");
    fs::create_dir_all(&root)
        .map_err(|error| format!("Unable to create voice profile directory: {error}"))?;
    Ok(root)
}

fn read_voice_profile(path: &Path) -> Result<CustomVoiceProfile, String> {
    let bytes = fs::read(path).map_err(|error| format!("Unable to read voice profile: {error}"))?;
    serde_json::from_slice(&bytes).map_err(|error| format!("Invalid voice profile metadata: {error}"))
}

fn write_voice_profile(path: &Path, profile: &CustomVoiceProfile) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(profile)
        .map_err(|error| format!("Unable to serialize voice profile: {error}"))?;
    fs::write(path, bytes).map_err(|error| format!("Unable to save voice profile: {error}"))
}

#[tauri::command]
fn save_custom_voice_profile(
    app: tauri::AppHandle,
    input: SaveCustomVoiceProfileInput,
) -> Result<CustomVoiceProfile, String> {
    let id = validate_profile_id(&input.id)?.to_string();
    let name = input.name.trim();
    if name.is_empty() || name.len() > 80 {
        return Err("Custom voice name must contain 1 to 80 characters".to_string());
    }
    if !(8.0..=35.0).contains(&input.duration_seconds) {
        return Err("Custom voice reference must be between 8 and 35 seconds".to_string());
    }

    let wav = BASE64_STANDARD
        .decode(input.wav_base64.as_bytes())
        .map_err(|error| format!("Invalid voice sample encoding: {error}"))?;
    if wav.len() < 44 || &wav[0..4] != b"RIFF" || &wav[8..12] != b"WAVE" {
        return Err("The processed voice sample is not a valid WAV file".to_string());
    }

    let directory = voice_profiles_root(&app)?.join(&id);
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Unable to create custom voice folder: {error}"))?;
    let reference_path = directory.join("reference.wav");
    fs::write(&reference_path, wav)
        .map_err(|error| format!("Unable to save custom voice reference: {error}"))?;

    let metadata_path = directory.join("profile.json");
    let existing = if metadata_path.exists() {
        read_voice_profile(&metadata_path).ok()
    } else {
        None
    };
    let now = now_millis();
    let profile = CustomVoiceProfile {
        id,
        name: name.to_string(),
        language: input.language,
        gender_hint: input.gender_hint,
        duration_seconds: input.duration_seconds,
        created_at: existing.as_ref().map(|item| item.created_at).unwrap_or(now),
        updated_at: now,
        reference_path: reference_path.to_string_lossy().to_string(),
        processing_state: "reference-ready".to_string(),
        processing_error: None,
        engine_id: None,
    };
    write_voice_profile(&metadata_path, &profile)?;
    Ok(profile)
}

#[tauri::command]
fn list_custom_voice_profiles(app: tauri::AppHandle) -> Result<Vec<CustomVoiceProfile>, String> {
    let root = voice_profiles_root(&app)?;
    let mut profiles = Vec::new();
    for entry in fs::read_dir(root).map_err(|error| format!("Unable to list custom voices: {error}"))? {
        let entry = entry.map_err(|error| format!("Unable to inspect custom voice: {error}"))?;
        let metadata_path = entry.path().join("profile.json");
        if metadata_path.exists() {
            if let Ok(profile) = read_voice_profile(&metadata_path) {
                profiles.push(profile);
            }
        }
    }
    profiles.sort_by(|left, right| right.updated_at.cmp(&left.updated_at));
    Ok(profiles)
}

#[tauri::command]
fn update_custom_voice_profile_processing(
    app: tauri::AppHandle,
    input: UpdateCustomVoiceProcessingInput,
) -> Result<CustomVoiceProfile, String> {
    let id = validate_profile_id(&input.id)?;
    let metadata_path = voice_profiles_root(&app)?.join(id).join("profile.json");
    let mut profile = read_voice_profile(&metadata_path)?;
    profile.processing_state = input.processing_state;
    profile.engine_id = input.engine_id;
    profile.processing_error = input.processing_error;
    profile.updated_at = now_millis();
    write_voice_profile(&metadata_path, &profile)?;
    Ok(profile)
}

#[tauri::command]
fn delete_custom_voice_profile(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let id = validate_profile_id(&id)?;
    let directory = voice_profiles_root(&app)?.join(id);
    if directory.exists() {
        fs::remove_dir_all(directory)
            .map_err(|error| format!("Unable to delete custom voice: {error}"))?;
    }
    Ok(())
}

#[tauri::command]
fn get_system_idle_ms() -> Result<u64, String> {
    system_idle::read_idle_ms()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct KeyboardActivitySnapshot {
    sequence: u64,
    backend_revision: &'static str,
    detector_mode: &'static str,
}

#[tauri::command]
fn get_keyboard_activity_snapshot_v2() -> KeyboardActivitySnapshot {
    KeyboardActivitySnapshot {
        sequence: keyboard_activity::sequence(),
        backend_revision: "phase-5.4-keyboard-v3",
        detector_mode: keyboard_activity::mode(),
    }
}

// Kept temporarily so an older cached frontend cannot spam a command-not-found
// error while the Vite cache is being replaced. Phase 5.2 does not use it.
#[tauri::command]
fn poll_global_keyboard_activity() -> bool {
    false
}

fn start_keyboard_activity_stream() {
    keyboard_activity::start();
}



#[derive(Default)]
struct LocalVoiceEngineProcess {
    child: Mutex<Option<Child>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalVoiceEngineProcessStatus {
    running: bool,
    owned_by_app: bool,
    pid: Option<u32>,
    log_path: Option<String>,
    detail: String,
}

fn voice_engine_port_open() -> bool {
    let address: SocketAddr = match "127.0.0.1:17843".parse() {
        Ok(value) => value,
        Err(_) => return false,
    };
    TcpStream::connect_timeout(&address, Duration::from_millis(180)).is_ok()
}

fn voice_engine_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("voice-engine");
    if dev.join("xtts_server.py").exists() {
        return Ok(dev);
    }
    let resource = app
        .path()
        .resource_dir()
        .map_err(|error| format!("Unable to resolve Desktop Buddy resources: {error}"))?
        .join("voice-engine");
    if resource.join("xtts_server.py").exists() {
        return Ok(resource);
    }
    Err("Desktop Buddy could not find voice-engine/xtts_server.py".to_string())
}

fn voice_engine_log_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_log_dir()
        .map_err(|error| format!("Unable to resolve app log directory: {error}"))?;
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Unable to create app log directory: {error}"))?;
    Ok(directory.join("local-voice-engine.log"))
}

fn voice_engine_status(
    app: &tauri::AppHandle,
    state: &LocalVoiceEngineProcess,
) -> LocalVoiceEngineProcessStatus {
    let mut guard = state.child.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut pid = None;
    let mut owned = false;
    if let Some(child) = guard.as_mut() {
        match child.try_wait() {
            Ok(None) => {
                pid = Some(child.id());
                owned = true;
            }
            Ok(Some(_)) | Err(_) => {
                *guard = None;
            }
        }
    }
    let running = voice_engine_port_open();
    let log_path = voice_engine_log_path(app).ok().map(|path| path.to_string_lossy().to_string());
    LocalVoiceEngineProcessStatus {
        running,
        owned_by_app: owned,
        pid,
        log_path,
        detail: if running && owned {
            "Local voice engine is running as a hidden Desktop Buddy child process.".to_string()
        } else if running {
            "Local voice engine is already running externally.".to_string()
        } else {
            "Local voice engine is not running.".to_string()
        },
    }
}

#[tauri::command]
fn get_local_voice_engine_process_status(
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalVoiceEngineProcess>,
) -> LocalVoiceEngineProcessStatus {
    voice_engine_status(&app, &state)
}

#[tauri::command]
fn start_local_voice_engine(
    app: tauri::AppHandle,
    state: tauri::State<'_, LocalVoiceEngineProcess>,
) -> Result<LocalVoiceEngineProcessStatus, String> {
    let current = voice_engine_status(&app, &state);
    if current.running {
        return Ok(current);
    }

    let root = voice_engine_root(&app)?;
    let python = root.join(".venv").join("Scripts").join("python.exe");
    if !python.exists() {
        return Err(format!(
            "Custom/local voices are not installed yet. Expected Python at {}",
            python.display()
        ));
    }
    let server = root.join("xtts_server.py");
    let log_path = voice_engine_log_path(&app)?;
    let stdout = OpenOptions::new().create(true).append(true).open(&log_path)
        .map_err(|error| format!("Unable to open local voice log: {error}"))?;
    let stderr = stdout.try_clone()
        .map_err(|error| format!("Unable to clone local voice log handle: {error}"))?;

    let voice_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Unable to resolve voice data directory: {error}"))?
        .join("local-voice-engine");
    fs::create_dir_all(&voice_data_dir)
        .map_err(|error| format!("Unable to create voice data directory: {error}"))?;

    let mut command = Command::new(&python);
    command
        .current_dir(&root)
        .arg(&server)
        .env("DESKTOP_BUDDY_VOICE_DATA", &voice_data_dir)
        .stdout(Stdio::from(stdout))
        .stderr(Stdio::from(stderr));
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let child = command.spawn().map_err(|error| format!("Unable to start local voice engine: {error}"))?;
    {
        let mut guard = state.child.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        *guard = Some(child);
    }

    for _ in 0..80 {
        if voice_engine_port_open() {
            return Ok(voice_engine_status(&app, &state));
        }
        std::thread::sleep(Duration::from_millis(125));
    }
    Err(format!(
        "The local voice engine did not become ready. Check {}",
        log_path.display()
    ))
}

#[tauri::command]
fn stop_local_voice_engine(state: tauri::State<'_, LocalVoiceEngineProcess>) -> Result<(), String> {
    let mut guard = state.child.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(mut child) = guard.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    Ok(())
}


#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EdgeTtsVoiceDescriptor {
    id: String,
    label: String,
    language: String,
    gender_hint: String,
    #[serde(default)]
    content_categories: Vec<String>,
    #[serde(default)]
    personalities: Vec<String>,
    #[serde(default)]
    multilingual: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EdgeTtsSynthesizeInput {
    text: String,
    voice_id: String,
    #[serde(default)]
    fallback_voice_ids: Vec<String>,
    rate_percent: i32,
    pitch_hz: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EdgeTtsSynthesisResult {
    audio_base64: String,
    mime_type: String,
    voice_used: String,
    attempt_count: usize,
    warning: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WhisperTranscribeInput {
    audio_base64: String,
    mime_type: String,
    model: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WhisperTranscriptionResult {
    text: String,
    language: String,
    language_probability: f64,
    model: String,
}

fn voice_engine_tools_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("voice-engine");
    if dev.is_dir() {
        return Ok(dev);
    }
    let resource = app
        .path()
        .resource_dir()
        .map_err(|error| format!("Unable to resolve Desktop Buddy resources: {error}"))?
        .join("voice-engine");
    if resource.is_dir() {
        return Ok(resource);
    }
    Err("Desktop Buddy could not find the voice-engine directory.".to_string())
}

fn voice_engine_python(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let root = voice_engine_tools_root(app)?;
    let python = root.join(".venv").join("Scripts").join("python.exe");
    if !python.exists() {
        return Err(format!(
            "The voice-engine Python environment was not found at {}",
            python.display()
        ));
    }
    Ok((root, python))
}

fn append_voice_diagnostic(app: &tauri::AppHandle, file_name: &str, detail: &str) {
    let Ok(directory) = app.path().app_log_dir() else { return; };
    if fs::create_dir_all(&directory).is_err() { return; }
    let path = directory.join(file_name);
    let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) else { return; };
    let timestamp = now_millis();
    let _ = std::io::Write::write_all(
        &mut file,
        format!("\n[{timestamp}]\n{detail}\n").as_bytes(),
    );
}

fn edge_tts_fallback_catalog() -> Vec<EdgeTtsVoiceDescriptor> {
    [
        ("en-IN-NeerjaExpressiveNeural", "Neerja Expressive — India", "en-IN", "feminine"),
        ("en-IN-NeerjaNeural", "Neerja — India", "en-IN", "feminine"),
        ("en-IN-PrabhatNeural", "Prabhat — India", "en-IN", "masculine"),
        ("hi-IN-SwaraNeural", "Swara — Hindi", "hi-IN", "feminine"),
        ("hi-IN-MadhurNeural", "Madhur — Hindi", "hi-IN", "masculine"),
        ("es-ES-ElviraNeural", "Elvira — Spanish", "es-ES", "feminine"),
        ("es-ES-AlvaroNeural", "Alvaro — Spanish", "es-ES", "masculine"),
        ("ru-RU-SvetlanaNeural", "Svetlana — Russian", "ru-RU", "feminine"),
        ("ru-RU-DmitryNeural", "Dmitry — Russian", "ru-RU", "masculine"),
        ("en-US-AvaMultilingualNeural", "Ava Multilingual — United States", "en-US", "feminine"),
        ("en-US-EmmaMultilingualNeural", "Emma Multilingual — United States", "en-US", "feminine"),
        ("en-US-AndrewMultilingualNeural", "Andrew Multilingual — United States", "en-US", "masculine"),
        ("en-US-BrianMultilingualNeural", "Brian Multilingual — United States", "en-US", "masculine"),
        ("gu-IN-DhwaniNeural", "Dhwani — Gujarati", "gu-IN", "feminine"),
        ("gu-IN-NiranjanNeural", "Niranjan — Gujarati", "gu-IN", "masculine"),
        ("bn-IN-TanishaaNeural", "Tanishaa — Bengali", "bn-IN", "feminine"),
        ("bn-IN-BashkarNeural", "Bashkar — Bengali", "bn-IN", "masculine"),
        ("mr-IN-AarohiNeural", "Aarohi — Marathi", "mr-IN", "feminine"),
        ("mr-IN-ManoharNeural", "Manohar — Marathi", "mr-IN", "masculine"),
        ("ta-IN-PallaviNeural", "Pallavi — Tamil", "ta-IN", "feminine"),
        ("ta-IN-ValluvarNeural", "Valluvar — Tamil", "ta-IN", "masculine"),
        ("te-IN-ShrutiNeural", "Shruti — Telugu", "te-IN", "feminine"),
        ("te-IN-MohanNeural", "Mohan — Telugu", "te-IN", "masculine"),
        ("ur-IN-GulNeural", "Gul — Urdu", "ur-IN", "feminine"),
        ("ur-IN-SalmanNeural", "Salman — Urdu", "ur-IN", "masculine"),
        ("fr-FR-DeniseNeural", "Denise — French", "fr-FR", "feminine"),
        ("fr-FR-HenriNeural", "Henri — French", "fr-FR", "masculine"),
        ("de-DE-KatjaNeural", "Katja — German", "de-DE", "feminine"),
        ("de-DE-ConradNeural", "Conrad — German", "de-DE", "masculine"),
    ]
    .into_iter()
    .map(|(id, label, language, gender_hint)| EdgeTtsVoiceDescriptor {
        id: id.to_string(),
        label: label.to_string(),
        language: language.to_string(),
        gender_hint: gender_hint.to_string(),
        content_categories: Vec::new(),
        personalities: Vec::new(),
        multilingual: id.to_ascii_lowercase().contains("multilingual"),
    })
    .collect()
}

fn edge_tts_voice_cache_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_cache_dir()
        .map_err(|error| format!("Unable to resolve the Edge TTS cache directory: {error}"))?
        .join("edge-tts");
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Unable to create the Edge TTS cache directory: {error}"))?;
    Ok(directory.join("voice-catalog.json"))
}

fn json_string(value: &serde_json::Value, key: &str) -> String {
    value.get(key).and_then(|item| item.as_str()).unwrap_or_default().to_string()
}

fn json_string_list(value: Option<&serde_json::Value>) -> Vec<String> {
    value
        .and_then(|item| item.as_array())
        .map(|items| {
            items.iter().filter_map(|item| item.as_str().map(str::to_string)).collect()
        })
        .unwrap_or_default()
}

fn edge_voice_label(short_name: &str, friendly_name: &str) -> String {
    let compact = short_name
        .split('-')
        .skip(2)
        .collect::<Vec<_>>()
        .join(" ")
        .replace("Neural", "")
        .replace("Multilingual", " Multilingual")
        .trim()
        .to_string();
    if !compact.is_empty() { compact } else if !friendly_name.is_empty() { friendly_name.to_string() } else { short_name.to_string() }
}

fn discover_edge_tts_voices(app: &tauri::AppHandle) -> Result<Vec<EdgeTtsVoiceDescriptor>, String> {
    let (root, python) = voice_engine_python(app)?;
    let code = "import asyncio,json,edge_tts; print(json.dumps(asyncio.run(edge_tts.list_voices()), ensure_ascii=False))";
    let mut command = Command::new(&python);
    command.current_dir(&root).arg("-c").arg(code);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().map_err(|error| format!("Unable to start Edge TTS voice discovery: {error}"))?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr).trim().to_string();
        append_voice_diagnostic(app, "edge-tts.log", &format!("Voice discovery failed:\n{detail}"));
        return Err("Edge voice discovery is temporarily unavailable.".to_string());
    }
    let raw: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("Edge voice discovery returned invalid JSON: {error}"))?;
    let entries = raw.as_array().ok_or_else(|| "Edge voice discovery returned an unexpected response.".to_string())?;
    let mut voices = Vec::new();
    for item in entries {
        let id = json_string(item, "ShortName");
        if id.is_empty() { continue; }
        let language = {
            let locale = json_string(item, "Locale");
            if locale.is_empty() { id.split('-').take(2).collect::<Vec<_>>().join("-") } else { locale }
        };
        let gender = json_string(item, "Gender").to_ascii_lowercase();
        let tag = item.get("VoiceTag");
        let content_categories = json_string_list(tag.and_then(|value| value.get("ContentCategories")));
        let personalities = json_string_list(tag.and_then(|value| value.get("VoicePersonalities")));
        let friendly = json_string(item, "FriendlyName");
        voices.push(EdgeTtsVoiceDescriptor {
            label: edge_voice_label(&id, &friendly),
            language,
            gender_hint: if gender == "male" { "masculine".to_string() } else { "feminine".to_string() },
            multilingual: id.to_ascii_lowercase().contains("multilingual"),
            id,
            content_categories,
            personalities,
        });
    }
    voices.sort_by(|left, right| left.language.cmp(&right.language).then(left.label.cmp(&right.label)));
    if voices.is_empty() { return Err("Edge voice discovery returned no voices.".to_string()); }
    Ok(voices)
}

#[tauri::command]
fn edge_tts_list_voices(app: tauri::AppHandle) -> Result<Vec<EdgeTtsVoiceDescriptor>, String> {
    match discover_edge_tts_voices(&app) {
        Ok(voices) => {
            if let Ok(path) = edge_tts_voice_cache_path(&app) {
                if let Ok(bytes) = serde_json::to_vec_pretty(&voices) { let _ = fs::write(path, bytes); }
            }
            Ok(voices)
        }
        Err(discovery_error) => {
            if let Ok(path) = edge_tts_voice_cache_path(&app) {
                if let Ok(bytes) = fs::read(path) {
                    if let Ok(cached) = serde_json::from_slice::<Vec<EdgeTtsVoiceDescriptor>>(&bytes) {
                        if !cached.is_empty() { return Ok(cached); }
                    }
                }
            }
            append_voice_diagnostic(&app, "edge-tts.log", &format!("Using bundled voice fallback: {discovery_error}"));
            Ok(edge_tts_fallback_catalog())
        }
    }
}

fn valid_edge_voice_id(value: &str) -> bool {
    value.len() >= 8 && value.len() <= 100 && value.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-')
}

fn edge_tts_cache_directory(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_cache_dir()
        .map_err(|error| format!("Unable to resolve the Edge TTS cache directory: {error}"))?
        .join("edge-tts");
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Unable to create the Edge TTS cache directory: {error}"))?;
    Ok(directory)
}

fn run_edge_tts_attempt(
    app: &tauri::AppHandle,
    root: &Path,
    python: &Path,
    text: &str,
    voice_id: &str,
    rate: i32,
    pitch: i32,
) -> Result<Vec<u8>, String> {
    let output_path = edge_tts_cache_directory(app)?.join(format!("{}.mp3", uuid::Uuid::new_v4()));
    let mut command = Command::new(python);
    command
        .current_dir(root)
        .arg("-m")
        .arg("edge_tts")
        .arg("--voice")
        .arg(voice_id)
        .arg("--text")
        .arg(text)
        .arg(format!("--rate={rate:+}%"))
        .arg(format!("--pitch={pitch:+}Hz"))
        .arg("--write-media")
        .arg(&output_path);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().map_err(|error| format!("Unable to start Edge TTS: {error}"))?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let _ = fs::remove_file(&output_path);
        return Err(if detail.is_empty() { "Edge TTS failed without diagnostic output.".to_string() } else { detail });
    }
    let bytes = fs::read(&output_path).map_err(|error| format!("Unable to read generated Edge TTS audio: {error}"))?;
    let _ = fs::remove_file(&output_path);
    if bytes.is_empty() { return Err("Edge TTS generated an empty audio file.".to_string()); }
    Ok(bytes)
}

#[tauri::command]
fn edge_tts_synthesize(
    app: tauri::AppHandle,
    input: EdgeTtsSynthesizeInput,
) -> Result<EdgeTtsSynthesisResult, String> {
    let text = input.text.trim();
    if text.is_empty() { return Err("Edge TTS received empty text.".to_string()); }
    if text.chars().count() > 1_200 { return Err("An Edge TTS speech chunk is limited to 1,200 characters.".to_string()); }
    if !valid_edge_voice_id(&input.voice_id) { return Err("The selected Edge voice identifier is invalid.".to_string()); }

    let (root, python) = voice_engine_python(&app)?;
    let rate = input.rate_percent.clamp(-50, 100);
    let pitch = input.pitch_hz.clamp(-50, 50);
    let mut attempts: Vec<(String, i32, i32)> = vec![(input.voice_id.clone(), rate, pitch)];
    // Retry the selected voice once even at neutral prosody. NoAudioReceived is
    // often transient, so immediately abandoning a healthy preferred voice is
    // unnecessarily jarring.
    attempts.push((input.voice_id.clone(), 0, 0));
    for voice in input.fallback_voice_ids {
        if valid_edge_voice_id(&voice) && !attempts.iter().any(|item| item.0.as_str() == voice.as_str()) {
            attempts.push((voice, 0, 0));
        }
    }
    attempts.truncate(8);

    let mut failures = Vec::new();
    for (index, (voice, attempt_rate, attempt_pitch)) in attempts.iter().enumerate() {
        match run_edge_tts_attempt(&app, &root, &python, text, voice, *attempt_rate, *attempt_pitch) {
            Ok(bytes) => {
                let warning = if index == 0 {
                    None
                } else if voice != &input.voice_id {
                    Some(format!("The selected Edge voice was temporarily unavailable, so {} was used for this reply.", voice))
                } else if rate != 0 || pitch != 0 {
                    Some("Edge speech was retried with neutral speed and pitch for this reply.".to_string())
                } else {
                    Some("Edge speech succeeded after one temporary retry.".to_string())
                };
                return Ok(EdgeTtsSynthesisResult {
                    audio_base64: BASE64_STANDARD.encode(bytes),
                    mime_type: "audio/mpeg".to_string(),
                    voice_used: voice.clone(),
                    attempt_count: index + 1,
                    warning,
                });
            }
            Err(detail) => {
                failures.push(format!("Attempt {} — voice={} rate={} pitch={}:\n{}", index + 1, voice, attempt_rate, attempt_pitch, detail));
                if index + 1 < attempts.len() { std::thread::sleep(Duration::from_millis(220 + (index as u64 * 140))); }
            }
        }
    }

    let combined = failures.join("\n\n");
    append_voice_diagnostic(&app, "edge-tts.log", &combined);
    let lower = combined.to_ascii_lowercase();
    if lower.contains("no module named") || lower.contains("modulenotfounderror") {
        return Err(format!(
            "Edge TTS is not installed in Desktop Buddy's voice environment. Run: \"{}\" -m pip install --upgrade edge-tts aiohttp certifi",
            python.display()
        ));
    }
    if lower.contains("invalid rate") || lower.contains("invalid pitch") {
        return Err("Edge TTS rejected the speech speed or pitch. Reset both controls to Normal and try again.".to_string());
    }
    Err("Microsoft Edge speech did not return audio after retries. Desktop Buddy can use the configured backup voice for this reply; technical details were written to edge-tts.log.".to_string())
}

fn whisper_extension(mime_type: &str) -> &'static str {
    let lower = mime_type.to_ascii_lowercase();
    if lower.contains("ogg") { "ogg" } else if lower.contains("wav") { "wav" } else if lower.contains("mp4") { "m4a" } else { "webm" }
}

#[tauri::command]
fn whisper_transcribe_audio(
    app: tauri::AppHandle,
    input: WhisperTranscribeInput,
) -> Result<WhisperTranscriptionResult, String> {
    if !matches!(input.model.as_str(), "tiny" | "base" | "small") {
        return Err("The multilingual recognizer model must be tiny, base, or small.".to_string());
    }
    let audio = BASE64_STANDARD
        .decode(input.audio_base64.as_bytes())
        .map_err(|_| "The multilingual microphone recording was not valid base64 audio.".to_string())?;
    if audio.len() < 256 { return Err("The multilingual microphone recording was too short.".to_string()); }
    if audio.len() > 25 * 1024 * 1024 { return Err("The multilingual microphone recording exceeded 25 MB.".to_string()); }

    let (root, python) = voice_engine_python(&app)?;
    let bridge = root.join("whisper_bridge.py");
    if !bridge.exists() { return Err(format!("Desktop Buddy could not find {}", bridge.display())); }
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|error| format!("Unable to resolve the speech-recognition cache: {error}"))?
        .join("whisper-input");
    fs::create_dir_all(&cache).map_err(|error| format!("Unable to create the speech-recognition cache: {error}"))?;
    let audio_path = cache.join(format!("{}.{}", uuid::Uuid::new_v4(), whisper_extension(&input.mime_type)));
    fs::write(&audio_path, audio).map_err(|error| format!("Unable to save temporary microphone audio: {error}"))?;

    let mut command = Command::new(&python);
    command
        .current_dir(&root)
        .arg(&bridge)
        .arg("--audio")
        .arg(&audio_path)
        .arg("--model")
        .arg(&input.model);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().map_err(|error| format!("Unable to start the local multilingual recognizer: {error}"))?;
    let _ = fs::remove_file(&audio_path);
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr).trim().to_string();
        append_voice_diagnostic(&app, "whisper-recognition.log", &detail);
        let lower = detail.to_ascii_lowercase();
        if lower.contains("no module named") || lower.contains("faster_whisper") {
            return Err(format!(
                "Automatic multilingual recognition is not installed. Run: \"{}\" -m pip install -r \"{}\"",
                python.display(),
                root.join("requirements-multilingual.txt").display()
            ));
        }
        return Err("Local multilingual recognition failed. Technical details were written to whisper-recognition.log.".to_string());
    }
    let result: WhisperTranscriptionResult = serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("The local multilingual recognizer returned invalid output: {error}"))?;
    if result.text.trim().is_empty() { return Err("The local multilingual recognizer did not detect a complete phrase.".to_string()); }
    Ok(result)
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn get_push_to_talk_space_down() -> bool {
    #[link(name = "user32")]
    extern "system" { fn GetAsyncKeyState(virtual_key: i32) -> i16; }
    unsafe { ((GetAsyncKeyState(0x20) as u16) & 0x8000) != 0 }
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn get_push_to_talk_space_down() -> bool { false }

fn reinforce_overlay(window: &WebviewWindow, refresh_shell: bool) {
    let _ = window.set_always_on_top(true);
    let _ = window.set_skip_taskbar(true);
    if refresh_shell {
        let _ = native_overlay::enforce(window, true);
    } else {
        let _ = window.show();
        let _ = native_overlay::enforce(window, false);
    }
}

fn set_interaction(window: &WebviewWindow, enabled: bool) {
    let _ = window.set_ignore_cursor_events(!enabled);
    if enabled {
        reinforce_overlay(window, false);
    }
    let _ = window.emit("desktop-overlay-interaction", enabled);
}

fn place_bottom_right(window: &WebviewWindow) -> tauri::Result<()> {
    let monitor = window
        .current_monitor()?
        .or(window.primary_monitor()?);

    let Some(monitor) = monitor else {
        return Ok(());
    };

    let work_area = monitor.work_area();
    let window_size = window.outer_size()?;
    let margin = (OVERLAY_MARGIN_LOGICAL * monitor.scale_factor()).round() as i32;

    let x = work_area.position.x
        + work_area.size.width as i32
        - window_size.width as i32
        - margin;
    let y = work_area.position.y
        + work_area.size.height as i32
        - window_size.height as i32
        - margin;

    window.set_position(PhysicalPosition::new(x, y))?;
    let _ = window.emit("desktop-overlay-position-reset", ());
    Ok(())
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let enable_interaction = MenuItem::with_id(
        app,
        "enable-interaction",
        "Enable Interaction",
        true,
        None::<&str>,
    )?;
    let pass_through = MenuItem::with_id(
        app,
        "desktop-pass-through",
        "Desktop Pass-through",
        true,
        None::<&str>,
    )?;
    let reset_position = MenuItem::with_id(
        app,
        "reset-position",
        "Reset Position",
        true,
        None::<&str>,
    )?;
    let emergency_stop = MenuItem::with_id(
        app,
        "emergency-stop",
        "Emergency Stop (Ctrl+Shift+F12)",
        true,
        None::<&str>,
    )?;
    let reset_emergency_stop = MenuItem::with_id(
        app,
        "reset-emergency-stop",
        "Reset Emergency Stop",
        true,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Desktop Buddy", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &enable_interaction,
            &pass_through,
            &reset_position,
            &emergency_stop,
            &reset_emergency_stop,
            &separator,
            &quit,
        ],
    )?;

    let mut tray = TrayIconBuilder::with_id("desktop-buddy-tray")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("Desktop Buddy")
        .on_menu_event(|app, event| {
            let Some(window) = app.get_webview_window("main") else {
                return;
            };

            match event.id().as_ref() {
                "enable-interaction" => set_interaction(&window, true),
                "desktop-pass-through" => set_interaction(&window, false),
                "reset-position" => {
                    set_interaction(&window, true);
                    let _ = place_bottom_right(&window);
                }
                "emergency-stop" => {
                    let state = app.state::<SecurityState>();
                    let _ = security::set_emergency_stop_internal(
                        app,
                        state.inner(),
                        true,
                        Some("Emergency stop engaged from the system tray.".to_string()),
                        Some("tray".to_string()),
                    );
                }
                "reset-emergency-stop" => {
                    let state = app.state::<SecurityState>();
                    let _ = security::set_emergency_stop_internal(
                        app,
                        state.inner(),
                        false,
                        None,
                        Some("tray".to_string()),
                    );
                }
                "quit" => {
                    let state = app.state::<LocalVoiceEngineProcess>();
                    if let Ok(mut guard) = state.child.lock() {
                        if let Some(mut child) = guard.take() {
                            let _ = child.kill();
                            let _ = child.wait();
                        }
                    }
                    app.exit(0)
                },
                _ => {}
            }
        });

    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }

    tray.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            epsilon_get_desktop_snapshot,
            epsilon_read_active_window_context,
            get_system_idle_ms,
            get_keyboard_activity_snapshot_v2,
            poll_global_keyboard_activity,
            save_custom_voice_profile,
            list_custom_voice_profiles,
            update_custom_voice_profile_processing,
            delete_custom_voice_profile,
            start_local_voice_engine,
            get_local_voice_engine_process_status,
            stop_local_voice_engine,
            edge_tts_list_voices,
            edge_tts_synthesize,
            whisper_transcribe_audio,
            get_push_to_talk_space_down,
            ai_provider_initialize,
            ai_provider_snapshot,
            ai_provider_save_provider,
            ai_provider_remove_provider,
            ai_provider_add_credential,
            ai_provider_update_credential,
            ai_provider_reset_credential,
            ai_provider_delete_credential,
            ai_provider_update_routing,
            ai_provider_test,
            ai_provider_execute,
            memory_initialize,
            memory_upsert_entry,
            memory_list_entries,
            memory_search_entries,
            memory_related_entries,
            memory_entries_by_graph_keys,
            memory_set_pinned,
            memory_delete_entry,
            memory_clear,
            memory_stats,
            memory_find_by_id,
            memory_sync_vault,
            memory_open_graph,
            memory_open_vault,
            task_initialize,
            task_snapshot,
            task_upsert,
            task_append_event,
            task_delete,
            task_clear_completed,
            security_initialize,
            security_append_audit,
            security_list_audit,
            security_clear_audit,
            security_get_emergency_stop,
            security_set_emergency_stop,
            security_pick_folder,
            security_normalize_domain,
            security_process_start,
            security_process_poll,
            security_process_cancel,
            security_process_list,
        ])
        .manage(LocalVoiceEngineProcess::default())
        .setup(|app| {
            let provider_state = AiProviderState::load(app.handle()).map_err(|error| {
                std::io::Error::new(std::io::ErrorKind::Other, error)
            })?;
            app.manage(provider_state);
            let security_state = SecurityState::load(app.handle()).map_err(|error| {
                std::io::Error::new(std::io::ErrorKind::Other, error)
            })?;
            app.manage(security_state);
            build_tray(app)?;
            start_keyboard_activity_stream();
            push_to_talk::start(app.handle().clone());
            security::start_global_emergency_shortcut(app.handle().clone());

            if let Some(window) = app.get_webview_window("main") {
                reinforce_overlay(&window, true);
                let _ = window.set_ignore_cursor_events(false);
                let _ = place_bottom_right(&window);

                let overlay_window = window.clone();
                window.on_window_event(move |event| {
                    if matches!(event, WindowEvent::Focused(false)) {
                        // Re-assert without activating the window. Some Windows
                        // shell/app transitions can otherwise alter z-order or
                        // briefly recreate a taskbar button.
                        reinforce_overlay(&overlay_window, false);
                    }
                });
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Desktop Buddy");
}
