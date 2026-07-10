import { invoke } from "@tauri-apps/api/core";
import type { TaskEventRecord, TaskRecord, TaskSnapshot } from "../models/TaskTypes";

const EMPTY_NATIVE_SNAPSHOT: TaskSnapshot = {
  initialized: true,
  loading: false,
  tasks: [],
  events: [],
  stats: { total: 0, active: 0, waiting: 0, completed: 0, failed: 0, cancelled: 0 },
  databasePath: "Browser preview task storage",
  error: null,
  lastEvent: null,
};

export class TaskStore {
  private readonly previewTasks = new Map<string, TaskRecord>();
  private readonly previewEvents: TaskEventRecord[] = [];

  get nativeAvailable(): boolean {
    return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  }

  async initialize(): Promise<TaskSnapshot> {
    if (!this.nativeAvailable) return this.previewSnapshot();
    return invoke<TaskSnapshot>("task_initialize");
  }

  async snapshot(): Promise<TaskSnapshot> {
    if (!this.nativeAvailable) return this.previewSnapshot();
    return invoke<TaskSnapshot>("task_snapshot");
  }

  async upsert(task: TaskRecord): Promise<TaskRecord> {
    if (!this.nativeAvailable) {
      this.previewTasks.set(task.id, task);
      return task;
    }
    return invoke<TaskRecord>("task_upsert", { task });
  }

  async appendEvent(event: TaskEventRecord): Promise<TaskEventRecord> {
    if (!this.nativeAvailable) {
      this.previewEvents.unshift(event);
      this.previewEvents.splice(200);
      return event;
    }
    return invoke<TaskEventRecord>("task_append_event", { event });
  }

  async delete(id: string): Promise<void> {
    if (!this.nativeAvailable) {
      this.previewTasks.delete(id);
      return;
    }
    await invoke("task_delete", { id });
  }

  async clearCompleted(): Promise<TaskSnapshot> {
    if (!this.nativeAvailable) {
      for (const [id, task] of this.previewTasks) {
        if (["completed", "cancelled"].includes(task.status)) this.previewTasks.delete(id);
      }
      return this.previewSnapshot();
    }
    return invoke<TaskSnapshot>("task_clear_completed");
  }

  private previewSnapshot(): TaskSnapshot {
    const tasks = [...this.previewTasks.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    return {
      ...EMPTY_NATIVE_SNAPSHOT,
      tasks,
      events: [...this.previewEvents],
      stats: calculateStats(tasks),
      lastEvent: this.previewEvents[0] ?? null,
    };
  }
}

function calculateStats(tasks: readonly TaskRecord[]): TaskSnapshot["stats"] {
  return {
    total: tasks.length,
    active: tasks.filter(task => ["created", "queued", "running", "paused", "interrupted"].includes(task.status)).length,
    waiting: tasks.filter(task => task.status === "waiting-for-user").length,
    completed: tasks.filter(task => task.status === "completed").length,
    failed: tasks.filter(task => task.status === "failed").length,
    cancelled: tasks.filter(task => task.status === "cancelled").length,
  };
}
