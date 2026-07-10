import { useState } from "react";
import type { TaskEventRecord, TaskRecord, TaskSnapshot } from "../../tasks/models/TaskTypes";
import { parseTaskMetadata } from "../../tasks/services/TaskService";

interface TaskMonitorPanelProps {
  readonly snapshot: TaskSnapshot;
  readonly onRefresh: () => Promise<void>;
  readonly onRunDemo: (kind: "success" | "failure" | "approval") => Promise<void>;
  readonly onPause: (id: string) => Promise<void>;
  readonly onResume: (id: string) => Promise<void>;
  readonly onCancel: (id: string) => Promise<void>;
  readonly onRetry: (id: string) => Promise<void>;
  readonly onDelete: (id: string) => Promise<void>;
  readonly onClearCompleted: () => Promise<void>;
}

export function TaskMonitorPanel(props: TaskMonitorPanelProps) {
  const { snapshot } = props;
  const [busyTaskIds, setBusyTaskIds] = useState<ReadonlySet<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);

  const runTaskAction = async (taskId: string, action: () => Promise<void>) => {
    setActionError(null);
    setBusyTaskIds(current => new Set(current).add(taskId));
    try {
      await action();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusyTaskIds(current => {
        const next = new Set(current);
        next.delete(taskId);
        return next;
      });
    }
  };

  return (
    <div className="quick-panel-content task-monitor-panel">
      <div className="task-summary-grid">
        <div><b>{snapshot.stats.active}</b><span>active</span></div>
        <div><b>{snapshot.stats.waiting}</b><span>waiting</span></div>
        <div><b>{snapshot.stats.completed}</b><span>complete</span></div>
        <div><b>{snapshot.stats.failed}</b><span>failed</span></div>
      </div>

      <div className="task-monitor-actions">
        <button type="button" onClick={() => void props.onRefresh()}>Refresh</button>
        <button type="button" onClick={() => void props.onRunDemo("success")}>Success test</button>
        <button type="button" onClick={() => void props.onRunDemo("approval")}>Approval test</button>
        <button type="button" onClick={() => void props.onRunDemo("failure")}>Failure test</button>
        <button type="button" onClick={() => void props.onClearCompleted()}>Clear completed</button>
      </div>

      {snapshot.error && <p className="task-error">{snapshot.error}</p>}
      {actionError && <p className="task-error">Task action failed: {actionError}</p>}
      {snapshot.tasks.length === 0 && <p>No tasks yet. Provider requests and Phase 8 simulations will appear here.</p>}

      <div className="task-card-list">
        {snapshot.tasks.map(task => (
          <TaskCard
            key={task.id}
            task={task}
            busy={busyTaskIds.has(task.id)}
            parent={task.parentId ? snapshot.tasks.find(candidate => candidate.id === task.parentId) ?? null : null}
            children={snapshot.tasks.filter(candidate => candidate.parentId === task.id)}
            events={snapshot.events.filter(event => event.taskId === task.id).slice(0, 8)}
            onPause={() => runTaskAction(task.id, () => props.onPause(task.id))}
            onResume={() => runTaskAction(task.id, () => props.onResume(task.id))}
            onCancel={() => runTaskAction(task.id, () => props.onCancel(task.id))}
            onRetry={() => runTaskAction(task.id, () => props.onRetry(task.id))}
            onDelete={() => runTaskAction(task.id, () => props.onDelete(task.id))}
          />
        ))}
      </div>

      <small>Persistent task database: {snapshot.databasePath}</small>
    </div>
  );
}

function TaskCard({ task, parent, children, events, busy, onPause, onResume, onCancel, onRetry, onDelete }: {
  readonly task: TaskRecord;
  readonly parent: TaskRecord | null;
  readonly children: readonly TaskRecord[];
  readonly events: readonly TaskEventRecord[];
  readonly busy: boolean;
  readonly onPause: () => Promise<void>;
  readonly onResume: () => Promise<void>;
  readonly onCancel: () => Promise<void>;
  readonly onRetry: () => Promise<void>;
  readonly onDelete: () => Promise<void>;
}) {
  const active = ["created", "queued", "running", "waiting-for-user", "paused", "interrupted"].includes(task.status);
  const metadata = parseTaskMetadata(task.metadataJson);
  const resultFiles = Array.isArray(metadata.resultFiles) ? metadata.resultFiles : [];
  const completedChildren = children.filter(child => child.status === "completed").length;
  return (
    <article className={`task-card status-${task.status}`} aria-busy={busy}>
      <header><strong>{task.title}</strong><span>{task.status.replace(/-/g, " ")}</span></header>
      <small>{task.agentLabel ?? task.source} · {new Date(task.updatedAt).toLocaleTimeString()}</small>
      {parent && <small className="task-relation">Parent: {parent.title}</small>}
      {children.length > 0 && <small className="task-relation">Subtasks: {completedChildren}/{children.length} completed</small>}
      {task.currentStep && <p>{task.currentStep}</p>}
      {busy && <small className="task-action-pending">Action accepted; executor is running…</small>}
      <div className="task-progress"><i style={{ width: `${task.progress}%` }} /><span>{task.progress}%</span></div>
      {metadata.failureCategory && <small className="task-failure-category">Failure type: {metadata.failureCategory.replace(/-/g, " ")}</small>}
      {task.errorMessage && <p className="task-error">{task.errorMessage}</p>}
      {task.resultSummary && <p className="task-result">{task.resultSummary}</p>}
      {resultFiles.length > 0 && (
        <details className="task-result-files">
          <summary>Result files ({resultFiles.length})</summary>
          {resultFiles.map((file, index) => (
            <div key={`${file.name}-${index}`}>{file.name}{file.path ? ` — ${file.path}` : ""}</div>
          ))}
        </details>
      )}
      {events.length > 0 && (
        <details className="task-event-timeline">
          <summary>Recent activity</summary>
          {events.map(event => <div key={event.id}><time>{new Date(event.createdAt).toLocaleTimeString()}</time><span>{event.message}</span></div>)}
        </details>
      )}
      <div className="task-card-actions">
        {task.status === "running" && <button type="button" disabled={busy} onClick={() => void onPause()}>Pause</button>}
        {task.status === "paused" && <button type="button" disabled={busy} onClick={() => void onResume()}>{busy ? "Resuming…" : "Resume"}</button>}
        {task.status === "waiting-for-user" && <button type="button" disabled={busy} onClick={() => void onResume()}>{busy ? "Continuing…" : "Approve"}</button>}
        {["failed", "interrupted"].includes(task.status) && <button type="button" disabled={busy} onClick={() => void onRetry()}>{busy ? "Retrying…" : "Retry"}</button>}
        {active && <button type="button" disabled={busy} onClick={() => void onCancel()}>{task.status === "waiting-for-user" ? "Reject" : "Cancel"}</button>}
        {!active && <button type="button" disabled={busy} onClick={() => void onDelete()}>Delete</button>}
      </div>
    </article>
  );
}
