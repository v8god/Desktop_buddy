import { useEffect, useState } from "react";
import type { MemoryCaptureMode } from "../../services/preferences/BuddyPreferenceStore";
import type { MemoryClassificationUpdate, MemoryEntry, MemorySnapshot } from "../../memory/models/MemoryTypes";
import { predicateLabel, readStructuredRecord } from "../../memory/structured/StructuredMemory";

interface MemoryPanelProps {
  readonly mode: MemoryCaptureMode;
  readonly snapshot: MemorySnapshot;
  readonly onModeChange: (mode: MemoryCaptureMode) => void;
  readonly onSearch: (query: string) => void;
  readonly onAdd: (content: string) => Promise<void>;
  readonly onDelete: (id: string) => Promise<void>;
  readonly onEdit: (id: string, content: string) => Promise<void>;
  readonly onClassify: (id: string, patch: MemoryClassificationUpdate) => Promise<void>;
  readonly onPin: (id: string, pinned: boolean) => Promise<void>;
  readonly onConfirmCandidate: (id: string) => Promise<void>;
  readonly onClear: (scope: "all" | "turns" | "facts" | "summaries" | "candidates") => Promise<void>;
  readonly onRefresh: () => Promise<void>;
  readonly onOpenGraph: () => Promise<void>;
  readonly onOpenVault: () => Promise<void>;
  readonly onSyncVault: () => Promise<void>;
}

export function MemoryPanel(props: MemoryPanelProps) {
  const {
    mode, snapshot, onModeChange, onSearch, onAdd, onDelete, onEdit, onClassify, onPin,
    onConfirmCandidate, onClear, onRefresh, onOpenGraph, onOpenVault, onSyncVault,
  } = props;
  const [query, setQuery] = useState(snapshot.query);
  const [manualMemory, setManualMemory] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => setQuery(snapshot.query), [snapshot.query]);

  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try { await task(); } finally { setBusy(false); }
  };

  return (
    <div className="quick-panel-content memory-panel">
      <section className={`memory-mode-card ${mode}`}>
        <div>
          <strong>{mode === "private" ? "Private session" : "Memory active"}</strong>
          <p>
            {mode === "private"
              ? "New conversation turns and facts are not saved. Existing memory remains available."
              : "Almost every safe conversation turn is kept as timestamped episodic memory. Durable facts are separated by confidence, and uncertain facts wait for your approval."}
          </p>
        </div>
        <button type="button" onClick={() => onModeChange(mode === "normal" ? "private" : "normal")}>
          {mode === "normal" ? "Enter private mode" : "Resume memory"}
        </button>
      </section>

      <section className="memory-stat-grid" aria-label="Memory statistics">
        <div><b>{snapshot.stats.facts}</b><span>facts</span></div>
        <div><b>{snapshot.stats.candidates}</b><span>review</span></div>
        <div><b>{snapshot.stats.turns}</b><span>turns</span></div>
        <div><b>{snapshot.stats.summaries}</b><span>summaries</span></div>
        <div><b>{snapshot.stats.pinned}</b><span>pinned</span></div>
      </section>

      <section className="memory-portable-actions">
        <button type="button" disabled={busy} onClick={() => void run(onOpenGraph)}>Open memory graph</button>
        <button type="button" disabled={busy} onClick={() => void run(onOpenVault)}>Open Markdown vault</button>
        <button type="button" disabled={busy} onClick={() => void run(onSyncVault)}>Sync Obsidian edits</button>
        <p>The graph runs separately in your browser. Ordered stacks and person profiles are also generated under Collections/ and People/ in the Markdown vault.</p>
      </section>

      <form
        className="memory-add-row"
        onSubmit={event => {
          event.preventDefault();
          const value = manualMemory.trim();
          if (!value) return;
          void run(async () => {
            await onAdd(value);
            setManualMemory("");
          });
        }}
      >
        <input
          value={manualMemory}
          onChange={event => setManualMemory(event.target.value)}
          placeholder="Add a confirmed long-term memory…"
          maxLength={320}
        />
        <button type="submit" disabled={busy || !manualMemory.trim()}>Remember</button>
      </form>

      <form
        className="memory-search-row"
        onSubmit={event => {
          event.preventDefault();
          onSearch(query);
        }}
      >
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search saved memory…" />
        <button type="submit" disabled={snapshot.loading}>Search</button>
        <button type="button" onClick={() => { setQuery(""); onSearch(""); }}>Reset</button>
      </form>

      {snapshot.error && <p className="memory-error" role="alert">{snapshot.error}</p>}

      <section className="memory-entry-list" aria-live="polite">
        {snapshot.loading && <p className="memory-empty">Loading memory…</p>}
        {!snapshot.loading && snapshot.entries.length === 0 && (
          <p className="memory-empty">No saved memories match this view yet.</p>
        )}
        {snapshot.entries.map(entry => (
          <MemoryEntryCard
            key={entry.id}
            entry={entry}
            disabled={busy}
            onDelete={() => run(() => onDelete(entry.id))}
            onEdit={() => {
              const corrected = window.prompt("Correct this memory. The previous value remains in correction metadata.", entry.content);
              if (corrected !== null && corrected.trim() && corrected.trim() !== entry.content) {
                void run(() => onEdit(entry.id, corrected));
              }
            }}
            onClassify={() => {
              const metadata = readMetadata(entry.metadataJson);
              const category = window.prompt("Memory category", typeof metadata.category === "string" ? metadata.category : "");
              if (category === null) return;
              const subjectLabel = window.prompt("Subject label (User, a person's name, project, or topic)", typeof metadata.subjectLabel === "string" ? metadata.subjectLabel : "User");
              if (subjectLabel === null) return;
              const subjectTypeRaw = window.prompt("Subject type: user, person, project, or topic", typeof metadata.subjectType === "string" ? metadata.subjectType : "user");
              if (subjectTypeRaw === null) return;
              const predicate = window.prompt("Relationship/action, for example wants-to-watch, likes, dislikes, decision", typeof metadata.predicate === "string" ? metadata.predicate : "states");
              if (predicate === null) return;
              const object = window.prompt("Structured value or title", typeof metadata.object === "string" ? metadata.object : entry.content);
              if (object === null) return;
              const collectionKey = window.prompt("Collection key, for example anime, movie, series, book. Leave blank for no collection.", typeof metadata.collectionKey === "string" ? metadata.collectionKey : "");
              if (collectionKey === null) return;
              const validSubjectTypes = ["user", "person", "project", "topic"] as const;
              const subjectType = validSubjectTypes.includes(subjectTypeRaw as typeof validSubjectTypes[number])
                ? subjectTypeRaw as typeof validSubjectTypes[number]
                : "user";
              void run(() => onClassify(entry.id, {
                category: category.trim() || undefined,
                subjectType,
                subjectLabel: subjectLabel.trim() || undefined,
                predicate: predicate.trim() || undefined,
                object: object.trim() || undefined,
                collectionKey: collectionKey.trim() || null,
                collectionLabel: collectionKey.trim() || null,
              }));
            }}
            onPin={() => run(() => onPin(entry.id, !entry.pinned))}
            onOutdate={() => run(() => onClassify(entry.id, { markOutdated: true }))}
            onConfirm={() => run(() => onConfirmCandidate(entry.id))}
          />
        ))}
      </section>

      <section className="memory-storage-note">
        <strong>Indexed database</strong>
        <p>{snapshot.stats.databasePath}</p>
        <strong>Portable Markdown vault</strong>
        <p>{snapshot.stats.vaultPath}</p>
        <strong>Standalone graph file</strong>
        <p>{snapshot.stats.graphPath}</p>
        <small>
          SQLite is the fast index. Markdown notes and wikilinks are the portable layer for Obsidian and other editors.
          At-rest encryption is not enabled yet.
        </small>
      </section>

      <div className="memory-danger-actions">
        <button type="button" disabled={busy} onClick={() => void run(onRefresh)}>Refresh</button>
        <button
          type="button"
          disabled={busy || snapshot.stats.candidates === 0}
          onClick={() => {
            if (window.confirm("Dismiss every unconfirmed memory candidate?")) void run(() => onClear("candidates"));
          }}
        >Clear review</button>
        <button
          type="button"
          disabled={busy || snapshot.stats.turns === 0}
          onClick={() => {
            if (window.confirm("Delete all saved conversation turns? Facts and summaries will remain.")) {
              void run(() => onClear("turns"));
            }
          }}
        >Clear turns</button>
        <button
          type="button"
          className="danger"
          disabled={busy || snapshot.stats.total === 0}
          onClick={() => {
            if (window.confirm("Permanently delete every saved Desktop Buddy memory? This cannot be undone.")) {
              void run(() => onClear("all"));
            }
          }}
        >Clear all</button>
      </div>
    </div>
  );
}

function MemoryEntryCard({
  entry,
  disabled,
  onDelete,
  onEdit,
  onClassify,
  onPin,
  onOutdate,
  onConfirm,
}: {
  readonly entry: MemoryEntry;
  readonly disabled: boolean;
  readonly onDelete: () => void;
  readonly onEdit: () => void;
  readonly onClassify: () => void;
  readonly onPin: () => void;
  readonly onOutdate: () => void;
  readonly onConfirm: () => void;
}) {
  const metadata = readMetadata(entry.metadataJson);
  const structured = readStructuredRecord(entry);
  const confidence = typeof metadata.confidence === "number" ? Math.round(metadata.confidence * 100) : null;
  const reviewReason = typeof metadata.reviewReason === "string" ? metadata.reviewReason : null;
  const outdated = metadata.outdated === true;
  const importanceClass = typeof metadata.importanceClass === "string" ? metadata.importanceClass : importanceLabel(entry.importance);

  return (
    <article className={`memory-entry-card ${entry.kind} ${entry.pinned ? "pinned" : ""}`}>
      <header>
        <span>{entry.kind === "candidate" ? "needs review" : entry.kind}{entry.role ? ` · ${entry.role}` : ""}</span>
        <time dateTime={new Date(entry.updatedAt).toISOString()}>{formatMemoryTime(entry.updatedAt)}</time>
      </header>
      <p>{entry.content}</p>
      {outdated && <small className="memory-outdated-label">Outdated — excluded from normal AI retrieval</small>}
      <small className="memory-importance-label">Importance: {importanceClass} ({entry.importance}/10)</small>
      {structured && (
        <small className="memory-structured-path">
          {structured.subjectType === "user" ? "You" : structured.subjectLabel}
          {" → "}{predicateLabel(structured.predicate)}
          {structured.collectionLabel ? ` → ${structured.collectionLabel}` : ""}
        </small>
      )}
      {entry.kind === "candidate" && (
        <small className="memory-review-reason">
          {confidence !== null ? `${confidence}% confidence. ` : ""}{reviewReason ?? "Not certain enough to use automatically."}
        </small>
      )}
      <footer>
        <button type="button" disabled={disabled} onClick={onEdit}>Edit text</button>
        <button type="button" disabled={disabled} onClick={onClassify}>Classify</button>
        {entry.kind === "candidate" && <button type="button" disabled={disabled} onClick={onConfirm}>Keep as fact</button>}
        {entry.kind !== "candidate" && <button type="button" disabled={disabled} onClick={onPin}>{entry.pinned ? "Unpin" : "Pin"}</button>}
        {entry.kind !== "candidate" && !outdated && <button type="button" disabled={disabled} onClick={onOutdate}>Mark outdated</button>}
        <button type="button" disabled={disabled} className="danger" onClick={onDelete}>{entry.kind === "candidate" ? "Dismiss" : "Delete"}</button>
      </footer>
    </article>
  );
}

function readMetadata(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function formatMemoryTime(timestamp: number): string {
  const date = new Date(timestamp);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { day: "numeric", month: "short" });
}

function importanceLabel(score: number): string {
  return score >= 9 ? "critical" : score >= 7 ? "high" : score >= 4 ? "medium" : "low";
}
