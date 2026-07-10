use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    cmp::Reverse,
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    process::Command,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

const MEMORY_DATABASE_FILE: &str = "desktop-buddy-memory.sqlite3";
const MEMORY_VAULT_DIRECTORY: &str = "Desktop Buddy Memory";
const MEMORY_GRAPH_FILE: &str = "Desktop Buddy Memory Graph.html";
const MEMORY_GRAPH_DATA_FILE: &str = "memory-graph-data.js";
const MAX_SEARCH_SCAN: usize = 2_000;
const NOTE_CONTENT_START: &str = "<!-- desktop-buddy-content:start -->";
const NOTE_CONTENT_END: &str = "<!-- desktop-buddy-content:end -->";
const GRAPH_HTML: &str = include_str!("../assets/memory-graph.html");

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryEntry {
    pub id: String,
    pub kind: String,
    pub role: Option<String>,
    pub content: String,
    pub normalized: String,
    pub source: String,
    pub session_id: Option<String>,
    pub importance: i64,
    pub pinned: bool,
    pub created_at: i64,
    pub updated_at: i64,
    pub metadata_json: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryEntryInput {
    pub id: String,
    pub kind: String,
    pub role: Option<String>,
    pub content: String,
    pub normalized: String,
    pub source: String,
    pub session_id: Option<String>,
    pub importance: i64,
    pub pinned: bool,
    pub created_at: i64,
    pub updated_at: i64,
    pub metadata_json: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryListQuery {
    pub kind: Option<String>,
    pub session_id: Option<String>,
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryStats {
    pub total: i64,
    pub turns: i64,
    pub facts: i64,
    pub summaries: i64,
    pub candidates: i64,
    pub pinned: i64,
    pub database_path: String,
    pub vault_path: String,
    pub graph_path: String,
    pub encrypted_at_rest: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GraphNode {
    id: String,
    label: String,
    kind: String,
    content: String,
    pinned: bool,
    importance: i64,
    updated_at: i64,
}

#[derive(Debug, Serialize)]
struct GraphEdge {
    source: String,
    target: String,
}

#[derive(Debug, Clone)]
struct StructuredHubItem {
    entry_id: String,
    subject_key: String,
    subject_label: String,
    subject_type: String,
    predicate: String,
    object: String,
    collection_key: Option<String>,
    collection_label: Option<String>,
    created_at: i64,
}

fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

fn memory_root(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Unable to resolve Desktop Buddy memory directory: {error}"))?
        .join("memory");
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Unable to create Desktop Buddy memory directory: {error}"))?;
    Ok(directory)
}

fn database_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(memory_root(app)?.join(MEMORY_DATABASE_FILE))
}

fn vault_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(memory_root(app)?.join(MEMORY_VAULT_DIRECTORY))
}

fn graph_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(vault_path(app)?.join(MEMORY_GRAPH_FILE))
}

fn open_database(app: &AppHandle) -> Result<Connection, String> {
    let path = database_path(app)?;
    let connection = Connection::open(path)
        .map_err(|error| format!("Unable to open Desktop Buddy memory database: {error}"))?;
    connection
        .execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             CREATE TABLE IF NOT EXISTS memory_entries (
               id TEXT PRIMARY KEY,
               kind TEXT NOT NULL,
               role TEXT,
               content TEXT NOT NULL,
               normalized TEXT NOT NULL,
               source TEXT NOT NULL,
               session_id TEXT,
               importance INTEGER NOT NULL DEFAULT 1,
               pinned INTEGER NOT NULL DEFAULT 0,
               created_at INTEGER NOT NULL,
               updated_at INTEGER NOT NULL,
               metadata_json TEXT NOT NULL DEFAULT '{}'
             );
             CREATE INDEX IF NOT EXISTS memory_entries_kind_updated
               ON memory_entries(kind, updated_at DESC);
             CREATE INDEX IF NOT EXISTS memory_entries_session_updated
               ON memory_entries(session_id, updated_at DESC);
             CREATE INDEX IF NOT EXISTS memory_entries_pinned_updated
               ON memory_entries(pinned DESC, updated_at DESC);
             CREATE TABLE IF NOT EXISTS memory_terms (
               entry_id TEXT NOT NULL,
               term TEXT NOT NULL,
               PRIMARY KEY(entry_id, term),
               FOREIGN KEY(entry_id) REFERENCES memory_entries(id) ON DELETE CASCADE
             );
             CREATE INDEX IF NOT EXISTS memory_terms_term ON memory_terms(term, entry_id);
             CREATE VIRTUAL TABLE IF NOT EXISTS memory_entries_fts USING fts5(
               id UNINDEXED,
               content,
               normalized,
               source,
               tokenize = 'unicode61'
             );",
        )
        .map_err(|error| format!("Unable to initialise Desktop Buddy memory database: {error}"))?;

    backfill_indexes(&connection)?;
    Ok(connection)
}

fn backfill_indexes(connection: &Connection) -> Result<(), String> {
    let fts_count: i64 = connection
        .query_row("SELECT COUNT(*) FROM memory_entries_fts", [], |row| row.get(0))
        .unwrap_or(0);
    let entry_count: i64 = connection
        .query_row("SELECT COUNT(*) FROM memory_entries", [], |row| row.get(0))
        .unwrap_or(0);
    if fts_count != entry_count {
        connection
            .execute("DELETE FROM memory_entries_fts", [])
            .map_err(|error| format!("Unable to rebuild memory search index: {error}"))?;
        connection
            .execute(
                "INSERT INTO memory_entries_fts(id, content, normalized, source)
                 SELECT id, content, normalized, source FROM memory_entries",
                [],
            )
            .map_err(|error| format!("Unable to populate memory search index: {error}"))?;
    }

    let term_count: i64 = connection
        .query_row("SELECT COUNT(*) FROM memory_terms", [], |row| row.get(0))
        .unwrap_or(0);
    if term_count == 0 && entry_count > 0 {
        let entries = select_entries(connection, None, None, entry_count.min(50_000) as usize)?;
        for entry in &entries {
            sync_entry_terms(connection, &entry.id, &entry.metadata_json)?;
        }
    }
    Ok(())
}

fn read_entry(row: &rusqlite::Row<'_>) -> rusqlite::Result<MemoryEntry> {
    Ok(MemoryEntry {
        id: row.get(0)?,
        kind: row.get(1)?,
        role: row.get(2)?,
        content: row.get(3)?,
        normalized: row.get(4)?,
        source: row.get(5)?,
        session_id: row.get(6)?,
        importance: row.get(7)?,
        pinned: row.get::<_, i64>(8)? != 0,
        created_at: row.get(9)?,
        updated_at: row.get(10)?,
        metadata_json: row.get(11)?,
    })
}

fn find_entry(connection: &Connection, id: &str) -> Result<Option<MemoryEntry>, String> {
    connection
        .query_row(
            "SELECT id, kind, role, content, normalized, source, session_id,
                    importance, pinned, created_at, updated_at, metadata_json
             FROM memory_entries WHERE id = ?1",
            params![id],
            read_entry,
        )
        .optional()
        .map_err(|error| format!("Unable to look up memory entry: {error}"))
}

fn upsert_entry_internal(connection: &Connection, entry: &MemoryEntryInput) -> Result<MemoryEntry, String> {
    connection
        .execute(
            "INSERT INTO memory_entries (
               id, kind, role, content, normalized, source, session_id,
               importance, pinned, created_at, updated_at, metadata_json
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
             ON CONFLICT(id) DO UPDATE SET
               kind = excluded.kind,
               role = excluded.role,
               content = excluded.content,
               normalized = excluded.normalized,
               source = excluded.source,
               session_id = excluded.session_id,
               importance = excluded.importance,
               pinned = excluded.pinned,
               updated_at = excluded.updated_at,
               metadata_json = excluded.metadata_json",
            params![
                &entry.id,
                &entry.kind,
                entry.role.as_deref(),
                &entry.content,
                &entry.normalized,
                &entry.source,
                entry.session_id.as_deref(),
                entry.importance,
                if entry.pinned { 1 } else { 0 },
                entry.created_at,
                entry.updated_at,
                &entry.metadata_json,
            ],
        )
        .map_err(|error| format!("Unable to save memory entry: {error}"))?;

    connection
        .execute("DELETE FROM memory_entries_fts WHERE id = ?1", params![&entry.id])
        .map_err(|error| format!("Unable to update memory search index: {error}"))?;
    connection
        .execute(
            "INSERT INTO memory_entries_fts(id, content, normalized, source) VALUES (?1, ?2, ?3, ?4)",
            params![&entry.id, &entry.content, &entry.normalized, &entry.source],
        )
        .map_err(|error| format!("Unable to update memory search index: {error}"))?;
    sync_entry_terms(connection, &entry.id, &entry.metadata_json)?;

    find_entry(connection, &entry.id)?.ok_or_else(|| "Saved memory could not be read back.".to_string())
}

fn sync_entry_terms(connection: &Connection, entry_id: &str, metadata_json: &str) -> Result<(), String> {
    connection
        .execute("DELETE FROM memory_terms WHERE entry_id = ?1", params![entry_id])
        .map_err(|error| format!("Unable to refresh memory graph terms: {error}"))?;
    for term in graph_keys_from_metadata(metadata_json) {
        connection
            .execute(
                "INSERT OR IGNORE INTO memory_terms(entry_id, term) VALUES (?1, ?2)",
                params![entry_id, term],
            )
            .map_err(|error| format!("Unable to save memory graph term: {error}"))?;
    }
    Ok(())
}

fn graph_keys_from_metadata(metadata_json: &str) -> Vec<String> {
    let parsed: Value = serde_json::from_str(metadata_json).unwrap_or(Value::Null);
    let mut keys: Vec<String> = parsed
        .get("graphKeys")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .take(32)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();

    if keys.is_empty() {
        if let Some(fact_type) = parsed.get("factType").and_then(Value::as_str) {
            keys.push(format!("type:{}", safe_filename(fact_type)));
        }
        if let Some(topics) = parsed.get("topics").and_then(Value::as_array) {
            keys.extend(
                topics
                    .iter()
                    .filter_map(Value::as_str)
                    .take(12)
                    .map(|topic| format!("topic:{}", safe_filename(topic))),
            );
        }
    }
    keys.sort();
    keys.dedup();
    keys
}

fn select_entries(
    connection: &Connection,
    kind: Option<&str>,
    session_id: Option<&str>,
    limit: usize,
) -> Result<Vec<MemoryEntry>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, kind, role, content, normalized, source, session_id,
                    importance, pinned, created_at, updated_at, metadata_json
             FROM memory_entries
             WHERE (?1 IS NULL OR kind = ?1)
               AND (?2 IS NULL OR session_id = ?2)
             ORDER BY pinned DESC, updated_at DESC
             LIMIT ?3",
        )
        .map_err(|error| format!("Unable to prepare memory query: {error}"))?;
    let rows = statement
        .query_map(params![kind, session_id, limit as i64], read_entry)
        .map_err(|error| format!("Unable to query memory entries: {error}"))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("Unable to read memory entry: {error}"))
}

fn calculate_stats(connection: &Connection, app: &AppHandle) -> Result<MemoryStats, String> {
    let count = |kind: Option<&str>| -> Result<i64, String> {
        let value = if let Some(kind) = kind {
            connection.query_row(
                "SELECT COUNT(*) FROM memory_entries WHERE kind = ?1",
                params![kind],
                |row| row.get(0),
            )
        } else {
            connection.query_row("SELECT COUNT(*) FROM memory_entries", [], |row| row.get(0))
        };
        value.map_err(|error| format!("Unable to count memory entries: {error}"))
    };
    let pinned = connection
        .query_row(
            "SELECT COUNT(*) FROM memory_entries WHERE pinned = 1",
            [],
            |row| row.get(0),
        )
        .map_err(|error| format!("Unable to count pinned memories: {error}"))?;

    Ok(MemoryStats {
        total: count(None)?,
        turns: count(Some("turn"))?,
        facts: count(Some("fact"))?,
        summaries: count(Some("summary"))?,
        candidates: count(Some("candidate"))?,
        pinned,
        database_path: database_path(app)?.display().to_string(),
        vault_path: vault_path(app)?.display().to_string(),
        graph_path: graph_path(app)?.display().to_string(),
        // The vault and SQLite database are local but not encrypted yet.
        encrypted_at_rest: false,
    })
}

fn is_graph_entry(kind: &str) -> bool {
    matches!(kind, "fact" | "summary" | "candidate")
}

fn ensure_vault(app: &AppHandle) -> Result<PathBuf, String> {
    let vault = vault_path(app)?;
    for child in ["Facts", "Summaries", "Review", "Topics", "People", "Collections", "Inbox"] {
        fs::create_dir_all(vault.join(child))
            .map_err(|error| format!("Unable to create memory vault folder {child}: {error}"))?;
    }

    let readme = vault.join("README.md");
    fs::write(
        &readme,
        "# Desktop Buddy Memory\n\nThis folder is a normal Markdown vault. Open this folder directly in Obsidian or another Markdown editor.\n\n- `Facts/` contains confirmed long-term memories.\n- `Review/` contains uncertain candidates that Desktop Buddy will not use until approved.\n- `Summaries/` contains compact session summaries.\n- `People/` contains generated person profiles, grouped by name.\n- `Collections/` contains ordered stacks such as Anime, Movies, Books, and Games.\n- `Topics/` contains generated graph hubs.\n- `Inbox/` accepts ordinary `.md` notes; use **Sync Obsidian edits** in Desktop Buddy to import them as confirmed manual memories.\n\nCollection order follows the first time each item was saved. Repeating the same item updates it without duplicating it. The SQLite database remains the fast index; Markdown remains the portable layer.\n",
    )
    .map_err(|error| format!("Unable to create memory vault README: {error}"))?;

    let graph = vault.join(MEMORY_GRAPH_FILE);
    if !graph.exists() || fs::read_to_string(&graph).unwrap_or_default() != GRAPH_HTML {
        fs::write(&graph, GRAPH_HTML)
            .map_err(|error| format!("Unable to create standalone memory graph: {error}"))?;
    }
    Ok(vault)
}

fn kind_folder(kind: &str) -> Option<&'static str> {
    match kind {
        "fact" => Some("Facts"),
        "summary" => Some("Summaries"),
        "candidate" => Some("Review"),
        _ => None,
    }
}

fn note_path(vault: &Path, entry: &MemoryEntry) -> Option<PathBuf> {
    kind_folder(&entry.kind).map(|folder| vault.join(folder).join(format!("{}.md", safe_filename(&entry.id))))
}

fn safe_filename(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '-' | '_') {
                character
            } else {
                '-'
            }
        })
        .collect();
    cleaned.trim_matches('-').chars().take(120).collect()
}

fn display_label(value: &str) -> String {
    value
        .split_once(':')
        .map(|(_, rest)| rest)
        .unwrap_or(value)
        .replace('-', " " ).replace('_', " ")
        .split_whitespace()
        .map(|word| {
            let mut chars = word.chars();
            chars
                .next()
                .map(|first| first.to_uppercase().collect::<String>() + chars.as_str())
                .unwrap_or_default()
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn title_for_entry(entry: &MemoryEntry) -> String {
    let compact = entry.content.replace('\n', " " ).replace('\r', " " );
    let mut title: String = compact.chars().take(72).collect();
    if compact.chars().count() > 72 {
        title.push('…');
    }
    if title.trim().is_empty() {
        display_label(&entry.id)
    } else {
        title
    }
}

fn yaml_string(value: &str) -> String {
    format!("\"{}\"", value.replace('\\', "\\\\").replace('"', "\\\"").replace('\n', " "))
}

fn metadata_string(metadata_json: &str, key: &str) -> Option<String> {
    serde_json::from_str::<Value>(metadata_json)
        .ok()?
        .get(key)?
        .as_str()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

fn structured_hub_item(entry: &MemoryEntry) -> Option<StructuredHubItem> {
    let parsed: Value = serde_json::from_str(&entry.metadata_json).ok()?;
    let record_type = parsed.get("recordType")?.as_str()?;
    if !matches!(record_type, "structured-relation" | "collection-item" | "single-value") {
        return None;
    }
    Some(StructuredHubItem {
        entry_id: entry.id.clone(),
        subject_key: parsed.get("subjectKey")?.as_str()?.to_string(),
        subject_label: parsed.get("subjectLabel")?.as_str()?.to_string(),
        subject_type: parsed.get("subjectType")?.as_str()?.to_string(),
        predicate: parsed.get("predicate")?.as_str()?.to_string(),
        object: parsed.get("object")?.as_str()?.to_string(),
        collection_key: parsed.get("collectionKey").and_then(Value::as_str).map(str::to_string),
        collection_label: parsed.get("collectionLabel").and_then(Value::as_str).map(str::to_string),
        created_at: entry.created_at,
    })
}

fn structured_note_links(metadata_json: &str) -> Vec<String> {
    let mut links = Vec::new();
    let subject_key = metadata_string(metadata_json, "subjectKey");
    let subject_label = metadata_string(metadata_json, "subjectLabel");
    let subject_type = metadata_string(metadata_json, "subjectType");
    if subject_type.as_deref() == Some("person") {
        if let (Some(key), Some(label)) = (subject_key.as_deref(), subject_label.as_deref()) {
            links.push(format!("[[People/{}|{}]]", safe_filename(key), label));
        }
    }
    let collection_key = metadata_string(metadata_json, "collectionKey");
    if let (Some(subject), Some(collection)) = (subject_key.as_deref(), collection_key.as_deref()) {
        let label = metadata_string(metadata_json, "collectionLabel")
            .unwrap_or_else(|| display_label(collection));
        let slug = safe_filename(&format!("{subject}-{collection}"));
        links.push(format!("[[Collections/{slug}|{label}]]"));
    }
    links
}

fn clear_generated_markdown(directory: &Path) {
    let Ok(files) = fs::read_dir(directory) else {
        return;
    };
    for file in files.flatten() {
        let path = file.path();
        if path.extension().and_then(|value| value.to_str()) == Some("md") {
            let _ = fs::remove_file(path);
        }
    }
}

fn write_structured_hubs(connection: &Connection, vault: &Path) -> Result<(), String> {
    let people_directory = vault.join("People");
    let collections_directory = vault.join("Collections");
    fs::create_dir_all(&people_directory)
        .map_err(|error| format!("Unable to create People memory folder: {error}"))?;
    fs::create_dir_all(&collections_directory)
        .map_err(|error| format!("Unable to create Collections memory folder: {error}"))?;
    clear_generated_markdown(&people_directory);
    clear_generated_markdown(&collections_directory);

    let entries = select_entries(connection, Some("fact"), None, 50_000)?;
    let mut people = HashMap::<String, (String, Vec<StructuredHubItem>)>::new();
    let mut collections = HashMap::<String, (String, String, Vec<StructuredHubItem>)>::new();

    for entry in &entries {
        let Some(item) = structured_hub_item(entry) else {
            continue;
        };
        if item.subject_type == "person" {
            people
                .entry(item.subject_key.clone())
                .or_insert_with(|| (item.subject_label.clone(), Vec::new()))
                .1
                .push(item.clone());
        }
        if let Some(collection_key) = item.collection_key.as_deref() {
            let hub_key = format!("{}:{}", item.subject_key, collection_key);
            let collection_label = item.collection_label.clone().unwrap_or_else(|| display_label(collection_key));
            collections
                .entry(hub_key)
                .or_insert_with(|| (item.subject_label.clone(), collection_label, Vec::new()))
                .2
                .push(item);
        }
    }

    let mut people: Vec<_> = people.into_iter().collect();
    people.sort_by(|left, right| left.1.0.to_lowercase().cmp(&right.1.0.to_lowercase()));
    for (subject_key, (label, mut items)) in people {
        items.sort_by(|left, right| left.created_at.cmp(&right.created_at).then_with(|| left.entry_id.cmp(&right.entry_id)));
        let mut body = format!(
            "---\ndesktop_buddy_subject_key: {}\ntags:\n  - desktop-buddy-person\n---\n\n# {}\n\nStructured profile generated from confirmed memories, in first-saved order.\n\n",
            yaml_string(&subject_key),
            label,
        );
        for (index, item) in items.iter().enumerate() {
            body.push_str(&format!(
                "{}. **{}** — {} · [[Facts/{}|source memory]]\n",
                index + 1,
                display_label(&item.predicate),
                item.object,
                safe_filename(&item.entry_id),
            ));
        }
        fs::write(people_directory.join(format!("{}.md", safe_filename(&subject_key))), body)
            .map_err(|error| format!("Unable to write person profile {label}: {error}"))?;
    }

    let mut collections: Vec<_> = collections.into_iter().collect();
    collections.sort_by(|left, right| left.1.1.to_lowercase().cmp(&right.1.1.to_lowercase()));
    for (hub_key, (subject_label, collection_label, mut items)) in collections {
        items.sort_by(|left, right| left.created_at.cmp(&right.created_at).then_with(|| left.entry_id.cmp(&right.entry_id)));
        let mut body = format!(
            "---\ndesktop_buddy_collection_key: {}\ndesktop_buddy_subject: {}\ntags:\n  - desktop-buddy-collection\n---\n\n# {}\n\nSubject: **{}**\n\nItems stay in the order they were first saved.\n\n",
            yaml_string(&hub_key),
            yaml_string(&subject_label),
            collection_label,
            subject_label,
        );
        for (index, item) in items.iter().enumerate() {
            body.push_str(&format!(
                "{}. **{}** — {} · [[Facts/{}|source memory]]\n",
                index + 1,
                item.object,
                display_label(&item.predicate),
                safe_filename(&item.entry_id),
            ));
        }
        let slug = safe_filename(&hub_key.replace(':', "-"));
        fs::write(collections_directory.join(format!("{slug}.md")), body)
            .map_err(|error| format!("Unable to write collection stack {collection_label}: {error}"))?;
    }
    Ok(())
}

fn write_entry_note(vault: &Path, entry: &MemoryEntry) -> Result<(), String> {
    let Some(path) = note_path(vault, entry) else {
        return Ok(());
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("Unable to create memory note folder: {error}"))?;
    }

    let metadata_b64 = BASE64_STANDARD.encode(entry.metadata_json.as_bytes());
    let graph_keys = graph_keys_from_metadata(&entry.metadata_json);
    let mut links = Vec::new();
    for key in &graph_keys {
        let slug = safe_filename(key);
        if slug.is_empty() {
            continue;
        }
        let topic_path = vault.join("Topics").join(format!("{slug}.md"));
        if !topic_path.exists() {
            fs::write(
                &topic_path,
                format!(
                    "---\ndesktop_buddy_topic: {}\ntags:\n  - desktop-buddy-topic\n---\n\n# {}\n\nGenerated topic hub for Desktop Buddy memory links.\n",
                    yaml_string(key),
                    display_label(key)
                ),
            )
            .map_err(|error| format!("Unable to create memory topic note: {error}"))?;
        }
        links.push(format!("[[Topics/{slug}|{}]]", display_label(key)));
    }
    links.extend(structured_note_links(&entry.metadata_json));
    links.sort();
    links.dedup();

    let role = entry.role.as_deref().unwrap_or("");
    let session_id = entry.session_id.as_deref().unwrap_or("");
    let body = format!(
        "---\ndesktop_buddy_id: {}\nkind: {}\nrole: {}\nsource: {}\nsession_id: {}\nimportance: {}\npinned: {}\ncreated_at: {}\nupdated_at: {}\ndesktop_buddy_metadata_b64: {}\ntags:\n  - desktop-buddy-memory\n  - desktop-buddy-{}\n---\n\n# {}\n\n{}\n{}\n{}\n\n## Connections\n{}\n",
        yaml_string(&entry.id),
        yaml_string(&entry.kind),
        yaml_string(role),
        yaml_string(&entry.source),
        yaml_string(session_id),
        entry.importance,
        entry.pinned,
        entry.created_at,
        entry.updated_at,
        metadata_b64,
        entry.kind,
        title_for_entry(entry),
        NOTE_CONTENT_START,
        entry.content.trim(),
        NOTE_CONTENT_END,
        if links.is_empty() { "_No generated connections yet._".to_string() } else { links.join(" · ") },
    );
    fs::write(&path, body)
        .map_err(|error| format!("Unable to write memory note {}: {error}", path.display()))
}

fn remove_entry_note(vault: &Path, entry: &MemoryEntry) {
    if let Some(path) = note_path(vault, entry) {
        let _ = fs::remove_file(path);
    }
}

fn export_all_entries(connection: &Connection, app: &AppHandle) -> Result<(), String> {
    let vault = ensure_vault(app)?;
    let entries = select_entries(connection, None, None, 50_000)?;
    let graph_entries: Vec<_> = entries.into_iter().filter(|entry| is_graph_entry(&entry.kind)).collect();
    let live_ids: HashSet<String> = graph_entries.iter().map(|entry| entry.id.clone()).collect();

    for entry in &graph_entries {
        write_entry_note(&vault, entry)?;
    }
    prune_stale_notes(&vault, &live_ids)?;
    write_structured_hubs(connection, &vault)?;
    write_graph_data(connection, &vault)?;
    Ok(())
}

fn prune_stale_notes(vault: &Path, live_ids: &HashSet<String>) -> Result<(), String> {
    for folder in ["Facts", "Summaries", "Review"] {
        let directory = vault.join(folder);
        let Ok(entries) = fs::read_dir(&directory) else {
            continue;
        };
        for file in entries.flatten() {
            let path = file.path();
            if path.extension().and_then(|value| value.to_str()) != Some("md") {
                continue;
            }
            let id = path.file_stem().and_then(|value| value.to_str()).unwrap_or_default();
            if !live_ids.contains(id) {
                let _ = fs::remove_file(path);
            }
        }
    }
    Ok(())
}

fn parse_frontmatter_value(text: &str, key: &str) -> Option<String> {
    let prefix = format!("{key}:");
    text.lines()
        .take_while(|line| !line.trim().is_empty() || line.trim() == "---")
        .find_map(|line| {
            let trimmed = line.trim();
            trimmed.strip_prefix(&prefix).map(|value| {
                value.trim().trim_matches('"').replace("\\\"", "\"").replace("\\\\", "\\")
            })
        })
}

fn parse_marked_content(text: &str) -> Option<String> {
    let start = text.find(NOTE_CONTENT_START)? + NOTE_CONTENT_START.len();
    let end = text[start..].find(NOTE_CONTENT_END)? + start;
    Some(text[start..end].trim().to_string())
}

fn normalize_text(text: &str) -> String {
    text.to_lowercase()
        .split(|character: char| !character.is_alphanumeric())
        .filter(|term| term.chars().count() >= 2)
        .collect::<Vec<_>>()
        .join(" ")
}

fn import_generated_notes(connection: &Connection, vault: &Path) -> Result<(), String> {
    for folder in ["Facts", "Summaries", "Review"] {
        let directory = vault.join(folder);
        let Ok(files) = fs::read_dir(directory) else {
            continue;
        };
        for file in files.flatten() {
            let path = file.path();
            if path.extension().and_then(|value| value.to_str()) != Some("md") {
                continue;
            }
            let Ok(text) = fs::read_to_string(&path) else {
                continue;
            };
            let Some(id) = parse_frontmatter_value(&text, "desktop_buddy_id") else {
                continue;
            };
            let Some(content) = parse_marked_content(&text) else {
                continue;
            };
            let Some(existing) = find_entry(connection, &id)? else {
                continue;
            };
            if existing.content.trim() == content.trim() {
                continue;
            }

            let mut metadata: Value = serde_json::from_str(&existing.metadata_json).unwrap_or_else(|_| json!({}));
            if let Some(object) = metadata.as_object_mut() {
                object.remove("vector");
                object.insert("editedInVault".to_string(), Value::Bool(true));
                object.insert("vaultEditedAt".to_string(), Value::from(now_millis()));
            }
            let updated = MemoryEntryInput {
                id: existing.id,
                kind: existing.kind,
                role: existing.role,
                content: content.clone(),
                normalized: normalize_text(&content),
                source: existing.source,
                session_id: existing.session_id,
                importance: existing.importance,
                pinned: existing.pinned,
                created_at: existing.created_at,
                updated_at: now_millis(),
                metadata_json: metadata.to_string(),
            };
            upsert_entry_internal(connection, &updated)?;
        }
    }
    Ok(())
}

fn import_inbox_notes(connection: &Connection, vault: &Path) -> Result<(), String> {
    let inbox = vault.join("Inbox");
    let Ok(files) = fs::read_dir(&inbox) else {
        return Ok(());
    };
    for file in files.flatten() {
        let path = file.path();
        if path.extension().and_then(|value| value.to_str()) != Some("md") {
            continue;
        }
        let text = fs::read_to_string(&path)
            .map_err(|error| format!("Unable to read Obsidian inbox note {}: {error}", path.display()))?;
        let content = parse_marked_content(&text).unwrap_or_else(|| strip_frontmatter(&text));
        let content = content.trim();
        if content.is_empty() {
            continue;
        }
        let canonical = path.to_string_lossy().to_lowercase();
        let id = format!("fact-obsidian-{:08x}", fnv1a(&canonical));
        let terms = top_terms(content, 6);
        let metadata = json!({
            "factType": "manual",
            "slotKey": format!("obsidian-inbox:{}", safe_filename(path.file_stem().and_then(|value| value.to_str()).unwrap_or("note"))),
            "confidence": 1.0,
            "durability": "permanent",
            "extractionPolicy": "obsidian-inbox",
            "tags": ["manual", "obsidian-inbox"],
            "entities": terms,
            "graphKeys": ["type:manual", "tag:obsidian-inbox"]
        });
        let existing = find_entry(connection, &id)?;
        let created_at = existing.as_ref().map(|entry| entry.created_at).unwrap_or_else(now_millis);
        let input = MemoryEntryInput {
            id,
            kind: "fact".to_string(),
            role: Some("user".to_string()),
            content: content.to_string(),
            normalized: normalize_text(content),
            source: "obsidian-inbox".to_string(),
            session_id: None,
            importance: 9,
            pinned: true,
            created_at,
            updated_at: now_millis(),
            metadata_json: metadata.to_string(),
        };
        upsert_entry_internal(connection, &input)?;
    }
    Ok(())
}

fn strip_frontmatter(text: &str) -> String {
    if !text.trim_start().starts_with("---") {
        return text.trim().to_string();
    }
    let mut separators = 0;
    let mut body = Vec::new();
    for line in text.lines() {
        if line.trim() == "---" {
            separators += 1;
            continue;
        }
        if separators >= 2 {
            body.push(line);
        }
    }
    body.join("\n").trim().to_string()
}

fn top_terms(text: &str, limit: usize) -> Vec<String> {
    let mut counts = HashMap::<String, usize>::new();
    for term in normalize_text(text).split_whitespace() {
        if term.chars().count() < 3 {
            continue;
        }
        *counts.entry(term.to_string()).or_default() += 1;
    }
    let mut terms: Vec<_> = counts.into_iter().collect();
    terms.sort_by(|left, right| right.1.cmp(&left.1).then_with(|| left.0.cmp(&right.0)));
    terms.into_iter().take(limit).map(|(term, _)| term).collect()
}

fn fnv1a(value: &str) -> u32 {
    let mut hash = 0x811c9dc5u32;
    for byte in value.as_bytes() {
        hash ^= *byte as u32;
        hash = hash.wrapping_mul(0x01000193);
    }
    hash
}

fn write_graph_data(connection: &Connection, vault: &Path) -> Result<(), String> {
    let entries = select_entries(connection, None, None, 50_000)?;
    let graph_entries: Vec<_> = entries.into_iter().filter(|entry| is_graph_entry(&entry.kind)).collect();
    let mut nodes = Vec::<GraphNode>::new();
    let mut edges = Vec::<GraphEdge>::new();
    let mut topics = HashSet::<String>::new();

    for entry in &graph_entries {
        nodes.push(GraphNode {
            id: entry.id.clone(),
            label: title_for_entry(entry),
            kind: entry.kind.clone(),
            content: entry.content.clone(),
            pinned: entry.pinned,
            importance: entry.importance,
            updated_at: entry.updated_at,
        });
        for key in graph_keys_from_metadata(&entry.metadata_json) {
            let topic_id = format!("topic:{}", safe_filename(&key));
            if topics.insert(topic_id.clone()) {
                nodes.push(GraphNode {
                    id: topic_id.clone(),
                    label: display_label(&key),
                    kind: "topic".to_string(),
                    content: format!("Topic hub: {key}"),
                    pinned: false,
                    importance: 4,
                    updated_at: entry.updated_at,
                });
            }
            edges.push(GraphEdge {
                source: entry.id.clone(),
                target: topic_id,
            });
        }
    }

    let memory_count = graph_entries.len();
    let topic_count = topics.len();
    let connection_count = edges.len();
    let payload = json!({
        "generatedAt": now_millis(),
        "nodes": nodes,
        "edges": edges,
        "stats": {
            "memories": memory_count,
            "topics": topic_count,
            "connections": connection_count
        }
    });
    let script = format!("window.DESKTOP_BUDDY_MEMORY_GRAPH = {};\n", payload);
    fs::write(vault.join(MEMORY_GRAPH_DATA_FILE), script)
        .map_err(|error| format!("Unable to write standalone memory graph data: {error}"))
}

fn open_with_default_app(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = Command::new("cmd");
        command.args(["/C", "start", ""]); // Empty title required by cmd start.
        command.arg(path);
        command
    };

    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("open");
        command.arg(path);
        command
    };

    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = {
        let mut command = Command::new("xdg-open");
        command.arg(path);
        command
    };

    command
        .spawn()
        .map_err(|error| format!("Unable to open {}: {error}", path.display()))?;
    Ok(())
}

#[tauri::command]
pub fn memory_initialize(app: AppHandle) -> Result<MemoryStats, String> {
    let connection = open_database(&app)?;
    let vault = ensure_vault(&app)?;
    import_generated_notes(&connection, &vault)?;
    import_inbox_notes(&connection, &vault)?;
    export_all_entries(&connection, &app)?;
    calculate_stats(&connection, &app)
}

#[tauri::command]
pub fn memory_upsert_entry(app: AppHandle, entry: MemoryEntryInput) -> Result<MemoryEntry, String> {
    let connection = open_database(&app)?;
    let saved = upsert_entry_internal(&connection, &entry)?;
    if is_graph_entry(&saved.kind) {
        let vault = ensure_vault(&app)?;
        write_entry_note(&vault, &saved)?;
        write_structured_hubs(&connection, &vault)?;
        write_graph_data(&connection, &vault)?;
    }
    Ok(saved)
}

#[tauri::command]
pub fn memory_list_entries(app: AppHandle, query: MemoryListQuery) -> Result<Vec<MemoryEntry>, String> {
    let connection = open_database(&app)?;
    select_entries(
        &connection,
        query.kind.as_deref(),
        query.session_id.as_deref(),
        query.limit.unwrap_or(100).clamp(1, 500) as usize,
    )
}

#[tauri::command]
pub fn memory_search_entries(app: AppHandle, query: String, limit: Option<u32>) -> Result<Vec<MemoryEntry>, String> {
    let connection = open_database(&app)?;
    let max_results = limit.unwrap_or(30).clamp(1, 150) as usize;
    let terms: Vec<String> = query
        .to_lowercase()
        .split(|character: char| !character.is_alphanumeric())
        .filter(|term| term.chars().count() >= 2)
        .take(20)
        .map(str::to_string)
        .collect();
    if terms.is_empty() {
        return select_entries(&connection, None, None, max_results);
    }

    let fts_query = terms
        .iter()
        .map(|term| format!("\"{}\"*", term.replace('"', "\"\"")))
        .collect::<Vec<_>>()
        .join(" OR ");
    let fts_result = (|| -> Result<Vec<MemoryEntry>, String> {
        let mut statement = connection
            .prepare(
                "SELECT e.id, e.kind, e.role, e.content, e.normalized, e.source, e.session_id,
                        e.importance, e.pinned, e.created_at, e.updated_at, e.metadata_json
                 FROM memory_entries_fts
                 JOIN memory_entries e ON e.id = memory_entries_fts.id
                 WHERE memory_entries_fts MATCH ?1
                 ORDER BY e.pinned DESC,
                          (CASE e.kind WHEN 'fact' THEN 8 WHEN 'summary' THEN 4 WHEN 'candidate' THEN -20 ELSE 0 END + e.importance) DESC,
                          bm25(memory_entries_fts),
                          e.updated_at DESC
                 LIMIT ?2",
            )
            .map_err(|error| format!("Unable to prepare indexed memory search: {error}"))?;
        let rows = statement
            .query_map(params![fts_query, max_results as i64], read_entry)
            .map_err(|error| format!("Unable to search indexed memory: {error}"))?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|error| format!("Unable to read indexed memory result: {error}"))
    })();
    if let Ok(entries) = fts_result {
        if !entries.is_empty() {
            return Ok(entries);
        }
    }

    // Fallback remains available if a platform SQLite build lacks FTS5.
    let mut entries = select_entries(&connection, None, None, MAX_SEARCH_SCAN)?;
    entries.sort_by_key(|entry| {
        let haystack = format!("{} {}", entry.normalized, entry.content.to_lowercase());
        let matched = terms.iter().filter(|term| haystack.contains(term.as_str())).count() as i64;
        let score = matched * 5
            + entry.importance.clamp(0, 10)
            + if entry.kind == "fact" { 8 } else if entry.kind == "summary" { 4 } else { 0 }
            + if entry.pinned { 20 } else { 0 };
        Reverse((score, entry.updated_at))
    });
    entries.retain(|entry| {
        let haystack = format!("{} {}", entry.normalized, entry.content.to_lowercase());
        terms.iter().any(|term| haystack.contains(term.as_str()))
    });
    entries.truncate(max_results);
    Ok(entries)
}

#[tauri::command]
pub fn memory_related_entries(
    app: AppHandle,
    entry_ids: Vec<String>,
    limit: Option<u32>,
) -> Result<Vec<MemoryEntry>, String> {
    let connection = open_database(&app)?;
    if entry_ids.is_empty() {
        return Ok(Vec::new());
    }
    let seed_ids: HashSet<String> = entry_ids.into_iter().take(20).collect();
    let mut terms = HashSet::<String>::new();
    for id in &seed_ids {
        let mut statement = connection
            .prepare("SELECT term FROM memory_terms WHERE entry_id = ?1")
            .map_err(|error| format!("Unable to prepare graph-neighbour query: {error}"))?;
        let rows = statement
            .query_map(params![id], |row| row.get::<_, String>(0))
            .map_err(|error| format!("Unable to read graph-neighbour terms: {error}"))?;
        for term in rows.flatten() {
            terms.insert(term);
        }
    }

    let mut overlap = HashMap::<String, usize>::new();
    for term in terms.into_iter().take(80) {
        let mut statement = connection
            .prepare("SELECT entry_id FROM memory_terms WHERE term = ?1")
            .map_err(|error| format!("Unable to prepare related-memory query: {error}"))?;
        let rows = statement
            .query_map(params![term], |row| row.get::<_, String>(0))
            .map_err(|error| format!("Unable to read related memories: {error}"))?;
        for id in rows.flatten() {
            if !seed_ids.contains(&id) {
                *overlap.entry(id).or_default() += 1;
            }
        }
    }

    let mut ranked = Vec::<(usize, MemoryEntry)>::new();
    for (id, shared) in overlap {
        if let Some(entry) = find_entry(&connection, &id)? {
            ranked.push((shared, entry));
        }
    }
    ranked.sort_by(|left, right| {
        right.0.cmp(&left.0)
            .then_with(|| right.1.pinned.cmp(&left.1.pinned))
            .then_with(|| right.1.importance.cmp(&left.1.importance))
            .then_with(|| right.1.updated_at.cmp(&left.1.updated_at))
    });
    Ok(ranked
        .into_iter()
        .take(limit.unwrap_or(40).clamp(1, 150) as usize)
        .map(|(_, entry)| entry)
        .collect())
}

#[tauri::command]
pub fn memory_entries_by_graph_keys(
    app: AppHandle,
    graph_keys: Vec<String>,
    require_all: Option<bool>,
    limit: Option<u32>,
) -> Result<Vec<MemoryEntry>, String> {
    let connection = open_database(&app)?;
    let keys: Vec<String> = graph_keys
        .into_iter()
        .map(|key| key.trim().to_string())
        .filter(|key| !key.is_empty())
        .take(20)
        .collect();
    if keys.is_empty() {
        return Ok(Vec::new());
    }

    let mut overlap = HashMap::<String, usize>::new();
    for key in &keys {
        let mut statement = connection
            .prepare("SELECT entry_id FROM memory_terms WHERE term = ?1")
            .map_err(|error| format!("Unable to prepare structured-memory query: {error}"))?;
        let rows = statement
            .query_map(params![key], |row| row.get::<_, String>(0))
            .map_err(|error| format!("Unable to query structured-memory key: {error}"))?;
        for id in rows.flatten() {
            *overlap.entry(id).or_default() += 1;
        }
    }

    let require_all = require_all.unwrap_or(true);
    let required_matches = if require_all { keys.len() } else { 1 };
    let mut entries = Vec::<MemoryEntry>::new();
    for (id, matches) in overlap {
        if matches < required_matches {
            continue;
        }
        if let Some(entry) = find_entry(&connection, &id)? {
            entries.push(entry);
        }
    }
    entries.sort_by(|left, right| {
        left.created_at
            .cmp(&right.created_at)
            .then_with(|| left.id.cmp(&right.id))
    });
    entries.truncate(limit.unwrap_or(200).clamp(1, 1_000) as usize);
    Ok(entries)
}

#[tauri::command]
pub fn memory_set_pinned(app: AppHandle, id: String, pinned: bool, updated_at: i64) -> Result<(), String> {
    let connection = open_database(&app)?;
    connection
        .execute(
            "UPDATE memory_entries SET pinned = ?2, updated_at = ?3 WHERE id = ?1",
            params![&id, if pinned { 1 } else { 0 }, updated_at],
        )
        .map_err(|error| format!("Unable to update pinned memory: {error}"))?;
    if let Some(entry) = find_entry(&connection, &id)? {
        if is_graph_entry(&entry.kind) {
            let vault = ensure_vault(&app)?;
            write_entry_note(&vault, &entry)?;
            write_structured_hubs(&connection, &vault)?;
            write_graph_data(&connection, &vault)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn memory_delete_entry(app: AppHandle, id: String) -> Result<(), String> {
    let connection = open_database(&app)?;
    let existing = find_entry(&connection, &id)?;
    connection
        .execute("DELETE FROM memory_entries WHERE id = ?1", params![&id])
        .map_err(|error| format!("Unable to delete memory entry: {error}"))?;
    connection
        .execute("DELETE FROM memory_entries_fts WHERE id = ?1", params![&id])
        .map_err(|error| format!("Unable to delete memory search entry: {error}"))?;
    if let Some(entry) = existing {
        if is_graph_entry(&entry.kind) {
            let vault = ensure_vault(&app)?;
            remove_entry_note(&vault, &entry);
            write_structured_hubs(&connection, &vault)?;
            write_graph_data(&connection, &vault)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn memory_clear(app: AppHandle, scope: String) -> Result<MemoryStats, String> {
    let connection = open_database(&app)?;
    match scope.as_str() {
        "turns" => connection.execute("DELETE FROM memory_entries WHERE kind = 'turn'", []),
        "facts" => connection.execute("DELETE FROM memory_entries WHERE kind = 'fact'", []),
        "summaries" => connection.execute("DELETE FROM memory_entries WHERE kind = 'summary'", []),
        "candidates" => connection.execute("DELETE FROM memory_entries WHERE kind = 'candidate'", []),
        "all" => connection.execute("DELETE FROM memory_entries", []),
        _ => return Err("Unknown memory clear scope.".to_string()),
    }
    .map_err(|error| format!("Unable to clear memory: {error}"))?;
    connection
        .execute("DELETE FROM memory_entries_fts", [])
        .map_err(|error| format!("Unable to clear memory search index: {error}"))?;
    connection
        .execute(
            "INSERT INTO memory_entries_fts(id, content, normalized, source)
             SELECT id, content, normalized, source FROM memory_entries",
            [],
        )
        .map_err(|error| format!("Unable to rebuild memory search index: {error}"))?;
    export_all_entries(&connection, &app)?;
    calculate_stats(&connection, &app)
}

#[tauri::command]
pub fn memory_stats(app: AppHandle) -> Result<MemoryStats, String> {
    let connection = open_database(&app)?;
    calculate_stats(&connection, &app)
}

#[tauri::command]
pub fn memory_find_by_id(app: AppHandle, id: String) -> Result<Option<MemoryEntry>, String> {
    let connection = open_database(&app)?;
    find_entry(&connection, &id)
}

#[tauri::command]
pub fn memory_sync_vault(app: AppHandle) -> Result<MemoryStats, String> {
    let connection = open_database(&app)?;
    let vault = ensure_vault(&app)?;
    import_generated_notes(&connection, &vault)?;
    import_inbox_notes(&connection, &vault)?;
    export_all_entries(&connection, &app)?;
    calculate_stats(&connection, &app)
}

#[tauri::command]
pub fn memory_open_graph(app: AppHandle) -> Result<String, String> {
    let connection = open_database(&app)?;
    let vault = ensure_vault(&app)?;
    import_generated_notes(&connection, &vault)?;
    import_inbox_notes(&connection, &vault)?;
    export_all_entries(&connection, &app)?;
    let path = graph_path(&app)?;
    open_with_default_app(&path)?;
    Ok(path.display().to_string())
}

#[tauri::command]
pub fn memory_open_vault(app: AppHandle) -> Result<String, String> {
    let path = ensure_vault(&app)?;
    open_with_default_app(&path)?;
    Ok(path.display().to_string())
}
