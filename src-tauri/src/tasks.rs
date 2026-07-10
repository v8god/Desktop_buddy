use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager};

const TASK_DATABASE_FILE: &str = "desktop-buddy-tasks.sqlite3";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskRecord {
    pub id: String,
    pub title: String,
    pub description: String,
    pub source: String,
    pub agent_id: Option<String>,
    pub agent_label: Option<String>,
    pub status: String,
    pub progress: i64,
    pub current_step: Option<String>,
    pub priority: String,
    pub parent_id: Option<String>,
    pub created_at: i64,
    pub started_at: Option<i64>,
    pub completed_at: Option<i64>,
    pub updated_at: i64,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
    pub result_summary: Option<String>,
    pub metadata_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskEventRecord {
    pub id: String,
    pub task_id: String,
    pub event_type: String,
    pub message: String,
    pub progress: Option<i64>,
    pub created_at: i64,
    pub metadata_json: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskStats {
    pub total: i64,
    pub active: i64,
    pub waiting: i64,
    pub completed: i64,
    pub failed: i64,
    pub cancelled: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskSnapshot {
    pub initialized: bool,
    pub loading: bool,
    pub tasks: Vec<TaskRecord>,
    pub events: Vec<TaskEventRecord>,
    pub stats: TaskStats,
    pub database_path: String,
    pub error: Option<String>,
    pub last_event: Option<TaskEventRecord>,
}

fn task_root(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Unable to resolve Desktop Buddy task directory: {error}"))?
        .join("tasks");
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Unable to create Desktop Buddy task directory: {error}"))?;
    Ok(directory)
}

fn database_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(task_root(app)?.join(TASK_DATABASE_FILE))
}

fn open_database(app: &AppHandle) -> Result<Connection, String> {
    let path = database_path(app)?;
    let connection = Connection::open(path)
        .map_err(|error| format!("Unable to open Desktop Buddy task database: {error}"))?;
    connection
        .execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             CREATE TABLE IF NOT EXISTS tasks (
               id TEXT PRIMARY KEY,
               title TEXT NOT NULL,
               description TEXT NOT NULL,
               source TEXT NOT NULL,
               agent_id TEXT,
               agent_label TEXT,
               status TEXT NOT NULL,
               progress INTEGER NOT NULL DEFAULT 0,
               current_step TEXT,
               priority TEXT NOT NULL DEFAULT 'normal',
               parent_id TEXT,
               created_at INTEGER NOT NULL,
               started_at INTEGER,
               completed_at INTEGER,
               updated_at INTEGER NOT NULL,
               error_code TEXT,
               error_message TEXT,
               result_summary TEXT,
               metadata_json TEXT NOT NULL DEFAULT '{}'
             );
             CREATE INDEX IF NOT EXISTS tasks_status_updated ON tasks(status, updated_at DESC);
             CREATE INDEX IF NOT EXISTS tasks_parent_updated ON tasks(parent_id, updated_at DESC);
             CREATE TABLE IF NOT EXISTS task_events (
               id TEXT PRIMARY KEY,
               task_id TEXT NOT NULL,
               event_type TEXT NOT NULL,
               message TEXT NOT NULL,
               progress INTEGER,
               created_at INTEGER NOT NULL,
               metadata_json TEXT NOT NULL DEFAULT '{}',
               FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE
             );
             CREATE INDEX IF NOT EXISTS task_events_task_created ON task_events(task_id, created_at DESC);",
        )
        .map_err(|error| format!("Unable to initialise Desktop Buddy task database: {error}"))?;
    Ok(connection)
}

fn list_tasks(connection: &Connection, limit: usize) -> Result<Vec<TaskRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, title, description, source, agent_id, agent_label, status, progress,
                    current_step, priority, parent_id, created_at, started_at, completed_at,
                    updated_at, error_code, error_message, result_summary, metadata_json
             FROM tasks ORDER BY updated_at DESC LIMIT ?1",
        )
        .map_err(|error| format!("Unable to prepare task query: {error}"))?;
    let rows = statement
        .query_map([limit as i64], |row| {
            Ok(TaskRecord {
                id: row.get(0)?, title: row.get(1)?, description: row.get(2)?, source: row.get(3)?,
                agent_id: row.get(4)?, agent_label: row.get(5)?, status: row.get(6)?, progress: row.get(7)?,
                current_step: row.get(8)?, priority: row.get(9)?, parent_id: row.get(10)?, created_at: row.get(11)?,
                started_at: row.get(12)?, completed_at: row.get(13)?, updated_at: row.get(14)?, error_code: row.get(15)?,
                error_message: row.get(16)?, result_summary: row.get(17)?, metadata_json: row.get(18)?,
            })
        })
        .map_err(|error| format!("Unable to query tasks: {error}"))?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|error| format!("Unable to read tasks: {error}"))
}

fn list_events(connection: &Connection, limit: usize) -> Result<Vec<TaskEventRecord>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, task_id, event_type, message, progress, created_at, metadata_json
             FROM task_events ORDER BY created_at DESC LIMIT ?1",
        )
        .map_err(|error| format!("Unable to prepare task event query: {error}"))?;
    let rows = statement
        .query_map([limit as i64], |row| {
            Ok(TaskEventRecord {
                id: row.get(0)?, task_id: row.get(1)?, event_type: row.get(2)?, message: row.get(3)?,
                progress: row.get(4)?, created_at: row.get(5)?, metadata_json: row.get(6)?,
            })
        })
        .map_err(|error| format!("Unable to query task events: {error}"))?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|error| format!("Unable to read task events: {error}"))
}

fn stats(connection: &Connection) -> Result<TaskStats, String> {
    let total: i64 = connection.query_row("SELECT COUNT(*) FROM tasks", [], |row| row.get(0)).unwrap_or(0);
    let active: i64 = connection.query_row("SELECT COUNT(*) FROM tasks WHERE status IN ('created','queued','running','paused','interrupted')", [], |row| row.get(0)).unwrap_or(0);
    let waiting: i64 = connection.query_row("SELECT COUNT(*) FROM tasks WHERE status = 'waiting-for-user'", [], |row| row.get(0)).unwrap_or(0);
    let completed: i64 = connection.query_row("SELECT COUNT(*) FROM tasks WHERE status = 'completed'", [], |row| row.get(0)).unwrap_or(0);
    let failed: i64 = connection.query_row("SELECT COUNT(*) FROM tasks WHERE status = 'failed'", [], |row| row.get(0)).unwrap_or(0);
    let cancelled: i64 = connection.query_row("SELECT COUNT(*) FROM tasks WHERE status = 'cancelled'", [], |row| row.get(0)).unwrap_or(0);
    Ok(TaskStats { total, active, waiting, completed, failed, cancelled })
}

fn snapshot(app: &AppHandle) -> Result<TaskSnapshot, String> {
    let connection = open_database(app)?;
    let tasks = list_tasks(&connection, 300)?;
    let events = list_events(&connection, 300)?;
    let last_event = events.first().cloned();
    Ok(TaskSnapshot {
        initialized: true,
        loading: false,
        tasks,
        events,
        stats: stats(&connection)?,
        database_path: database_path(app)?.display().to_string(),
        error: None,
        last_event,
    })
}

#[tauri::command]
pub fn task_initialize(app: AppHandle) -> Result<TaskSnapshot, String> {
    let connection = open_database(&app)?;
    connection
        .execute("UPDATE tasks SET status = 'interrupted', current_step = 'Interrupted when Desktop Buddy closed', updated_at = strftime('%s','now') * 1000 WHERE status IN ('queued','running','waiting-for-user')", [])
        .map_err(|error| format!("Unable to recover interrupted tasks: {error}"))?;
    snapshot(&app)
}

#[tauri::command]
pub fn task_snapshot(app: AppHandle) -> Result<TaskSnapshot, String> {
    snapshot(&app)
}

#[tauri::command]
pub fn task_upsert(app: AppHandle, task: TaskRecord) -> Result<TaskRecord, String> {
    let connection = open_database(&app)?;
    connection
        .execute(
            "INSERT INTO tasks (
               id, title, description, source, agent_id, agent_label, status, progress,
               current_step, priority, parent_id, created_at, started_at, completed_at,
               updated_at, error_code, error_message, result_summary, metadata_json
             ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)
             ON CONFLICT(id) DO UPDATE SET
               title=excluded.title, description=excluded.description, source=excluded.source,
               agent_id=excluded.agent_id, agent_label=excluded.agent_label, status=excluded.status,
               progress=excluded.progress, current_step=excluded.current_step, priority=excluded.priority,
               parent_id=excluded.parent_id, started_at=excluded.started_at, completed_at=excluded.completed_at,
               updated_at=excluded.updated_at, error_code=excluded.error_code, error_message=excluded.error_message,
               result_summary=excluded.result_summary, metadata_json=excluded.metadata_json",
            params![
                task.id, task.title, task.description, task.source, task.agent_id, task.agent_label,
                task.status, task.progress, task.current_step, task.priority, task.parent_id,
                task.created_at, task.started_at, task.completed_at, task.updated_at,
                task.error_code, task.error_message, task.result_summary, task.metadata_json,
            ],
        )
        .map_err(|error| format!("Unable to save task: {error}"))?;
    Ok(task)
}

#[tauri::command]
pub fn task_append_event(app: AppHandle, event: TaskEventRecord) -> Result<TaskEventRecord, String> {
    let connection = open_database(&app)?;
    connection
        .execute(
            "INSERT OR REPLACE INTO task_events (id, task_id, event_type, message, progress, created_at, metadata_json)
             VALUES (?1,?2,?3,?4,?5,?6,?7)",
            params![event.id, event.task_id, event.event_type, event.message, event.progress, event.created_at, event.metadata_json],
        )
        .map_err(|error| format!("Unable to save task event: {error}"))?;
    Ok(event)
}

#[tauri::command]
pub fn task_delete(app: AppHandle, id: String) -> Result<(), String> {
    let connection = open_database(&app)?;
    connection.execute("DELETE FROM tasks WHERE id = ?1", [id])
        .map_err(|error| format!("Unable to delete task: {error}"))?;
    Ok(())
}

#[tauri::command]
pub fn task_clear_completed(app: AppHandle) -> Result<TaskSnapshot, String> {
    let connection = open_database(&app)?;
    connection.execute("DELETE FROM tasks WHERE status IN ('completed','cancelled')", [])
        .map_err(|error| format!("Unable to clear completed tasks: {error}"))?;
    snapshot(&app)
}
