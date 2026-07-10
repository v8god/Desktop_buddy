import type {
  CreateTaskInput,
  TaskEventRecord,
  TaskExecutor,
  TaskFailureCategory,
  TaskListener,
  TaskMetadata,
  TaskRecord,
  TaskSnapshot,
  TaskStatus,
} from "../models/TaskTypes";
import { TaskStore } from "../storage/TaskStore";

const EMPTY_SNAPSHOT: TaskSnapshot = {
  initialized: false,
  loading: false,
  tasks: [],
  events: [],
  stats: { total: 0, active: 0, waiting: 0, completed: 0, failed: 0, cancelled: 0 },
  databasePath: "Not initialized",
  error: null,
  lastEvent: null,
};

const VALID_TRANSITIONS: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
  created: ["queued", "running", "waiting-for-user", "cancelled"],
  queued: ["running", "waiting-for-user", "paused", "failed", "cancelled", "interrupted"],
  running: ["waiting-for-user", "paused", "completed", "failed", "cancelled", "interrupted"],
  "waiting-for-user": ["queued", "running", "failed", "cancelled", "interrupted"],
  paused: ["queued", "running", "cancelled", "interrupted"],
  completed: [],
  failed: ["queued", "running", "cancelled"],
  cancelled: [],
  interrupted: ["queued", "running", "cancelled"],
};

type SimulationKind = "success" | "failure" | "approval";

export const PROVIDER_CONVERSATION_EXECUTOR_KIND = "provider-conversation-v1";

export class TaskService {
  private readonly store = new TaskStore();
  private readonly listeners = new Set<TaskListener>();
  private snapshot = EMPTY_SNAPSHOT;
  private readonly simulationTokens = new Map<string, symbol>();
  private readonly executors = new Map<string, TaskExecutor>();
  private readonly executorRuns = new Map<string, { readonly kind: string; readonly controller: AbortController; readonly token: symbol }>();

  getSnapshot(): TaskSnapshot {
    return this.snapshot;
  }

  subscribe(listener: TaskListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  async initialize(): Promise<void> {
    this.replace({ ...await this.store.initialize(), initialized: true, loading: false, error: null });
    await this.recoverQueuedSimulations();
    await this.recoverQueuedExecutors();
  }

  registerExecutor(kind: string, executor: TaskExecutor): () => void {
    const normalizedKind = kind.trim();
    if (!normalizedKind) throw new Error("Task executor kind is required.");
    this.executors.set(normalizedKind, executor);
    if (this.snapshot.initialized) void this.recoverQueuedExecutors(normalizedKind);
    return () => {
      if (this.executors.get(normalizedKind) === executor) this.executors.delete(normalizedKind);
    };
  }

  async refresh(): Promise<void> {
    this.replace({ ...await this.store.snapshot(), initialized: true, loading: false, error: null });
  }

  async create(input: CreateTaskInput): Promise<TaskRecord> {
    const now = Date.now();
    const metadata: TaskMetadata = {
      kind: typeof input.metadata?.kind === "string" ? input.metadata.kind : "general-task",
      celebrateOnComplete: input.metadata?.celebrateOnComplete === true,
      conversationTask: input.metadata?.conversationTask === true,
      requiresApproval: input.metadata?.requiresApproval === true,
      failureCategory: null,
      resultFiles: [],
      dependencies: [],
      ...input.metadata,
    };
    const task: TaskRecord = {
      id: createId("task"),
      title: input.title.trim().slice(0, 160) || "Untitled task",
      description: input.description?.trim().slice(0, 2_000) ?? "",
      source: input.source?.trim() || "Desktop Buddy",
      agentId: input.agentId ?? null,
      agentLabel: input.agentLabel ?? null,
      status: "created",
      progress: 0,
      currentStep: null,
      priority: input.priority ?? "normal",
      parentId: input.parentId ?? null,
      createdAt: now,
      startedAt: null,
      completedAt: null,
      updatedAt: now,
      errorCode: null,
      errorMessage: null,
      resultSummary: null,
      metadataJson: JSON.stringify(metadata),
    };
    await this.store.upsert(task);
    await this.event(task.id, "task.created", "Task created.", 0);
    await this.refresh();
    return task;
  }

  async transition(
    id: string,
    status: TaskStatus,
    patch: Partial<Pick<TaskRecord, "progress" | "currentStep" | "errorCode" | "errorMessage" | "resultSummary">> = {},
  ): Promise<TaskRecord> {
    const current = await this.findTask(id, true);
    if (!current) throw new Error("Task not found.");
    if (current.status !== status && !VALID_TRANSITIONS[current.status].includes(status)) {
      throw new Error(`Invalid task transition: ${current.status} → ${status}`);
    }
    const now = Date.now();
    const currentIsTerminal = ["completed", "failed", "cancelled"].includes(current.status);
    const nextIsTerminal = ["completed", "failed", "cancelled"].includes(status);
    const metadata = parseTaskMetadata(current.metadataJson);
    const nextMetadata: TaskMetadata = status === "failed"
      ? { ...metadata, failureCategory: classifyTaskFailure(patch.errorCode, patch.errorMessage) }
      : status === "queued" && currentIsTerminal
        ? { ...metadata, failureCategory: null }
        : metadata;
    const next: TaskRecord = {
      ...current,
      ...patch,
      status,
      progress: Math.max(0, Math.min(100, patch.progress ?? current.progress)),
      startedAt: status === "running"
        ? (currentIsTerminal || current.status === "interrupted" ? now : current.startedAt ?? now)
        : current.startedAt,
      completedAt: nextIsTerminal ? now : currentIsTerminal ? null : current.completedAt,
      updatedAt: now,
      metadataJson: JSON.stringify(nextMetadata),
    };
    await this.store.upsert(next);
    await this.event(id, `task.${status}`, patch.currentStep ?? status.replace(/-/g, " "), next.progress);
    await this.refresh();
    return next;
  }

  /** Context exposed to the conversation AI. It contains only current task summaries. */
  buildAgentContext(limit = 8): string {
    const tasks = this.snapshot.tasks
      .filter(task => ["queued", "running", "waiting-for-user", "paused", "failed", "interrupted"].includes(task.status))
      .slice(0, Math.max(1, limit));
    if (tasks.length === 0) return "";
    return tasks.map(task => {
      const parent = task.parentId
        ? this.snapshot.tasks.find(candidate => candidate.id === task.parentId)?.title ?? "unknown parent"
        : null;
      return [
        `- ${task.title}`,
        `status=${task.status}`,
        `progress=${task.progress}%`,
        task.currentStep ? `step=${task.currentStep}` : null,
        parent ? `parent=${parent}` : null,
      ].filter(Boolean).join("; ");
    }).join("\n");
  }

  async startProviderRequest(
    userText: string,
    agentLabel = "AI provider router",
    replayPayload?: unknown,
  ): Promise<TaskRecord> {
    const title = userText.replace(/\s+/gu, " ").trim().slice(0, 72);
    const replayPayloadJson = replayPayload === undefined ? undefined : safeJsonStringify(replayPayload);
    const task = await this.create({
      title: title ? `Answer: ${title}` : "Answer conversation request",
      description: userText,
      source: "Conversation",
      agentId: "secure-provider-router",
      agentLabel,
      priority: "normal",
      metadata: {
        kind: "conversation-request",
        conversationTask: true,
        celebrateOnComplete: false,
        executorKind: PROVIDER_CONVERSATION_EXECUTOR_KIND,
        retryable: true,
        replayVersion: 1,
        replayPayloadJson,
      },
    });
    await this.transition(task.id, "queued", { currentStep: "Selecting a healthy provider" });
    return this.transition(task.id, "running", { progress: 20, currentStep: "Generating the response" });
  }

  async completeProviderRequest(id: string, resultSummary: string): Promise<void> {
    await this.transition(id, "completed", {
      progress: 100,
      currentStep: "Response completed",
      resultSummary: resultSummary.slice(0, 500),
    });
  }

  async failProviderRequest(id: string, error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    await this.transition(id, "failed", {
      currentStep: "Provider request failed",
      errorCode: "provider-request",
      errorMessage: message.slice(0, 800),
    });
  }

  async pause(id: string): Promise<void> {
    this.simulationTokens.delete(id);
    this.executorRuns.get(id)?.controller.abort("Paused by user.");
    this.executorRuns.delete(id);
    await this.transition(id, "paused", { currentStep: "Paused by user" });
  }

  async resume(id: string): Promise<void> {
    const current = await this.findTask(id);
    if (!current) throw new Error("Task not found.");
    const simulationKind = detectSimulationKind(current);
    const executorKind = detectExecutorKind(current);

    if (current.status === "waiting-for-user") {
      if (simulationKind === "approval") {
        await this.transition(id, "queued", {
          progress: Math.max(45, current.progress),
          currentStep: "Approval received; restarting the simulation executor",
        });
        await this.continueSimulation(id, simulationKind);
        return;
      }
      if (executorKind) {
        this.assertExecutorAvailable(executorKind);
        await this.transition(id, "queued", {
          currentStep: "Approval accepted; starting the task executor",
        });
        void this.continueRegisteredExecutor(id, executorKind);
        return;
      }
      await this.transition(id, "queued", { currentStep: "Approved; waiting for an available executor" });
      return;
    }

    if (current.status === "paused" && simulationKind) {
      await this.transition(id, "queued", {
        progress: current.progress,
        currentStep: "Resume requested; restarting the simulation executor",
      });
      await this.continueSimulation(id, simulationKind);
      return;
    }

    if (current.status === "paused" && executorKind) {
      this.assertExecutorAvailable(executorKind);
      await this.transition(id, "queued", {
        progress: Math.max(0, current.progress),
        currentStep: "Resume accepted; restarting the task executor",
      });
      void this.continueRegisteredExecutor(id, executorKind);
      return;
    }

    await this.transition(id, "running", { currentStep: "Resumed by user" });
  }

  async cancel(id: string): Promise<void> {
    this.simulationTokens.delete(id);
    this.executorRuns.get(id)?.controller.abort("Cancelled by user.");
    this.executorRuns.delete(id);
    await this.transition(id, "cancelled", { currentStep: "Cancelled by user" });
  }

  async retry(id: string): Promise<void> {
    const current = await this.findTask(id);
    if (!current) throw new Error("Task not found.");
    const simulationKind = detectSimulationKind(current);
    const retryProgress = simulationKind === "approval" ? 45 : 0;

    if (simulationKind) {
      await this.transition(id, "queued", {
        progress: retryProgress,
        currentStep: `Retry accepted; restarting ${simulationKind} simulation executor`,
        errorCode: null,
        errorMessage: null,
        resultSummary: null,
      });
      await this.continueSimulation(id, simulationKind);
      return;
    }

    const executorKind = detectExecutorKind(current);
    if (!executorKind) {
      throw new Error("This task has no replay executor. Re-submit the original request instead of leaving it queued.");
    }
    this.assertExecutorAvailable(executorKind);
    await this.transition(id, "queued", {
      progress: 0,
      currentStep: "Retry accepted; starting the task executor",
      errorCode: null,
      errorMessage: null,
      resultSummary: null,
    });
    void this.continueRegisteredExecutor(id, executorKind);
  }

  async delete(id: string): Promise<void> {
    this.simulationTokens.delete(id);
    this.executorRuns.get(id)?.controller.abort("Task deleted.");
    this.executorRuns.delete(id);
    await this.store.delete(id);
    await this.refresh();
  }

  async clearCompleted(): Promise<void> {
    this.replace(await this.store.clearCompleted());
  }

  async runDemo(kind: SimulationKind): Promise<void> {
    const task = await this.create({
      title: kind === "success" ? "Five-step success test" : kind === "failure" ? "Failure-handling test" : "Approval request test",
      description: "Phase 8 simulated task used to validate task states, persistence, controls, notifications, and character reactions.",
      source: "Phase 8 simulator",
      agentId: "phase8-simulator",
      agentLabel: "Simulation agent",
      metadata: {
        kind: `simulation-${kind}`,
        simulationKind: kind,
        simulationVersion: 2,
        conversationTask: false,
        celebrateOnComplete: kind === "success",
        requiresApproval: kind === "approval",
      },
    });
    await this.transition(task.id, "queued", { currentStep: "Waiting in queue" });
    await this.continueSimulation(task.id, kind, true);
  }

  private assertExecutorAvailable(kind: string): void {
    if (!this.executors.has(kind)) {
      throw new Error(`The ${kind} retry executor is unavailable. Restart Desktop Buddy or re-submit the request.`);
    }
  }

  private async continueRegisteredExecutor(id: string, kind: string): Promise<void> {
    if (this.executorRuns.has(id)) return;
    const executor = this.executors.get(kind);
    if (!executor) {
      const current = await this.findTask(id, true);
      if (current?.status === "queued") {
        await this.transition(id, "failed", {
          currentStep: "Retry executor is unavailable",
          errorCode: "retry-executor-unavailable",
          errorMessage: `No executor is registered for ${kind}.`,
        }).catch(() => undefined);
      }
      return;
    }

    const controller = new AbortController();
    const token = Symbol(id);
    this.executorRuns.set(id, { kind, controller, token });
    try {
      await delay(120);
      let current = await this.findTask(id, true);
      if (!this.executorTokenMatches(id, token) || !current || current.status !== "queued") return;
      await this.transition(id, "running", {
        progress: Math.max(20, current.progress),
        currentStep: "Retry executor started",
      });
      current = await this.findTask(id, true);
      if (!current || current.status !== "running") return;

      const result = await executor(current, {
        signal: controller.signal,
        report: async (progress, currentStep) => {
          if (controller.signal.aborted || !this.executorTokenMatches(id, token)) return;
          const fresh = await this.findTask(id, true);
          if (!fresh || fresh.status !== "running") return;
          await this.transition(id, "running", { progress, currentStep });
        },
        append: async (message, progress = null) => {
          await this.event(id, "task.executor-message", message, progress);
        },
      });

      if (controller.signal.aborted || !this.executorTokenMatches(id, token)) return;
      const fresh = await this.findTask(id, true);
      if (!fresh || fresh.status !== "running") return;
      await this.transition(id, "completed", {
        progress: 100,
        currentStep: result.currentStep ?? "Retry completed",
        resultSummary: result.summary.slice(0, 2_000),
      });
    } catch (caught) {
      if (controller.signal.aborted) return;
      const fresh = await this.findTask(id, true);
      if (fresh && ["queued", "running"].includes(fresh.status)) {
        const message = caught instanceof Error ? caught.message : String(caught);
        await this.transition(id, "failed", {
          currentStep: "Retry executor failed",
          errorCode: "task-retry-executor",
          errorMessage: message.slice(0, 1_200),
        }).catch(() => undefined);
      }
    } finally {
      if (this.executorRuns.get(id)?.token === token) this.executorRuns.delete(id);
    }
  }

  private async recoverQueuedExecutors(onlyKind?: string): Promise<void> {
    for (const task of this.snapshot.tasks) {
      if (task.status !== "queued") continue;
      const kind = detectExecutorKind(task);
      if (!kind || (onlyKind && kind !== onlyKind) || !this.executors.has(kind)) continue;
      void this.continueRegisteredExecutor(task.id, kind);
    }
  }

  private executorTokenMatches(id: string, token: symbol): boolean {
    return this.executorRuns.get(id)?.token === token;
  }

  /**
   * Continue a persisted simulation from a queued state. The task is re-read
   * from the store before every step; this avoids the stale React snapshot race
   * that previously left recovered tasks queued forever after Retry/Approve.
   */
  private async continueSimulation(id: string, kind: SimulationKind, initialRun = false): Promise<void> {
    if (this.simulationTokens.has(id)) return;
    const token = Symbol(id);
    this.simulationTokens.set(id, token);

    try {
      await delay(250);
      let current = await this.findTask(id, true);
      if (!this.tokenMatches(id, token) || !current || current.status !== "queued") return;

      if (kind === "approval" && initialRun && current.progress < 45) {
        await this.transition(id, "running", { progress: 10, currentStep: "Starting simulated work" });
        await delay(700);
        current = await this.findTask(id, true);
        if (!this.tokenMatches(id, token) || !current || current.status !== "running") return;
        await this.transition(id, "waiting-for-user", {
          progress: 45,
          currentStep: "Waiting for user approval",
        });
        return;
      }

      const resumedProgress = kind === "approval" ? Math.max(55, current.progress) : Math.max(10, current.progress);
      await this.transition(id, "running", {
        progress: resumedProgress,
        currentStep: kind === "approval"
          ? "Approval accepted; resuming simulated work"
          : current.progress > 0
            ? "Retry executor started; resuming simulated work"
            : "Starting simulated work",
      });

      const steps = kind === "approval"
        ? [
            { progress: 68, currentStep: "Continuing approved step 3 of 5" },
            { progress: 82, currentStep: "Continuing approved step 4 of 5" },
            { progress: 94, currentStep: "Finishing approved step 5 of 5" },
          ] as const
        : [
            { progress: 25, currentStep: "Completed step 1 of 5" },
            { progress: 45, currentStep: "Completed step 2 of 5" },
            { progress: 65, currentStep: "Completed step 3 of 5" },
            { progress: 85, currentStep: "Completed step 4 of 5" },
          ] as const;

      for (const step of steps) {
        current = await this.findTask(id, true);
        if (current && current.progress >= step.progress) continue;
        await delay(500);
        current = await this.findTask(id, true);
        if (!this.tokenMatches(id, token) || !current || current.status !== "running") return;
        await this.transition(id, "running", step);
      }

      await delay(400);
      current = await this.findTask(id, true);
      if (!this.tokenMatches(id, token) || !current || current.status !== "running") return;

      if (kind === "failure") {
        await this.transition(id, "failed", {
          progress: 85,
          currentStep: "Simulated dependency failed",
          errorCode: "dependency-failure",
          errorMessage: "This is an intentional Phase 8 test failure.",
        });
      } else {
        await this.transition(id, "completed", {
          progress: 100,
          currentStep: kind === "approval" ? "Approved simulation completed" : "All simulated steps completed",
          resultSummary: kind === "approval"
            ? "The approval simulation continued after approval and completed normally."
            : "The Phase 8 success simulation completed normally.",
        });
      }
    } catch (caught) {
      const current = await this.findTask(id, true);
      if (current && ["queued", "running"].includes(current.status)) {
        const message = caught instanceof Error ? caught.message : String(caught);
        await this.transition(id, "failed", {
          currentStep: "Simulation executor failed while resuming",
          errorCode: "simulation-resume",
          errorMessage: message.slice(0, 800),
        }).catch(() => undefined);
      }
    } finally {
      if (this.simulationTokens.get(id) === token) this.simulationTokens.delete(id);
    }
  }

  /**
   * Handles tasks that were persisted as queued after an older build accepted
   * approval but failed to start its continuation. It never auto-runs an
   * interrupted task; interrupted tasks still require the explicit Retry click.
   */
  private async recoverQueuedSimulations(): Promise<void> {
    const candidates = this.snapshot.tasks.filter(task => {
      if (task.status !== "queued") return false;
      const kind = detectSimulationKind(task);
      if (!kind) return false;
      const step = task.currentStep?.toLocaleLowerCase() ?? "";
      return step.includes("retry") || step.includes("approval") || step.includes("resume");
    });
    for (const task of candidates) {
      const kind = detectSimulationKind(task);
      if (kind) void this.continueSimulation(task.id, kind);
    }
  }

  private tokenMatches(id: string, token: symbol): boolean {
    return this.simulationTokens.get(id) === token;
  }

  private async findTask(id: string, fresh = false): Promise<TaskRecord | null> {
    if (!fresh) {
      const cached = this.snapshot.tasks.find(task => task.id === id);
      if (cached) return cached;
    }
    return (await this.store.snapshot()).tasks.find(task => task.id === id) ?? null;
  }

  private async event(taskId: string, eventType: string, message: string, progress: number | null): Promise<TaskEventRecord> {
    const event: TaskEventRecord = {
      id: createId("event"),
      taskId,
      eventType,
      message,
      progress,
      createdAt: Date.now(),
      metadataJson: "{}",
    };
    const saved = await this.store.appendEvent(event);
    this.replace({ ...this.snapshot, lastEvent: saved });
    return saved;
  }

  private replace(snapshot: TaskSnapshot): void {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener(snapshot);
  }
}

export function parseTaskMetadata(metadataJson: string): TaskMetadata {
  try {
    const parsed = JSON.parse(metadataJson) as unknown;
    return parsed && typeof parsed === "object" ? parsed as TaskMetadata : {};
  } catch {
    return {};
  }
}

export function classifyTaskFailure(
  errorCode: string | null | undefined,
  errorMessage: string | null | undefined,
): TaskFailureCategory {
  const value = `${errorCode ?? ""} ${errorMessage ?? ""}`.toLocaleLowerCase();
  if (/auth|unauthor|forbidden|invalid key|credential/u.test(value)) return "authentication";
  if (/rate.?limit|429|quota|exhausted/u.test(value)) return "rate-limit";
  if (/network|fetch|connect|dns|socket|offline/u.test(value)) return "network";
  if (/permission|denied|access/u.test(value)) return "permission";
  if (/invalid input|validation|malformed/u.test(value)) return "invalid-input";
  if (/dependency/u.test(value)) return "dependency";
  if (/cancel/u.test(value)) return "cancelled";
  if (/config|missing model|missing endpoint/u.test(value)) return "configuration";
  if (/provider|service unavailable|503/u.test(value)) return "provider-unavailable";
  if (/tool|command|process/u.test(value)) return "tool-execution";
  return "internal";
}

function detectExecutorKind(task: TaskRecord): string | null {
  const metadata = parseTaskMetadata(task.metadataJson);
  if (typeof metadata.executorKind === "string" && metadata.executorKind.trim()) return metadata.executorKind.trim();
  const kind = typeof metadata.kind === "string" ? metadata.kind.toLocaleLowerCase() : "";
  if (kind === "conversation-request" || task.agentId === "secure-provider-router") {
    return PROVIDER_CONVERSATION_EXECUTOR_KIND;
  }
  return null;
}

function safeJsonStringify(value: unknown): string | undefined {
  try {
    const text = JSON.stringify(value);
    return text.length <= 120_000 ? text : undefined;
  } catch {
    return undefined;
  }
}

function detectSimulationKind(task: TaskRecord): SimulationKind | null {
  const metadata = parseTaskMetadata(task.metadataJson);
  const explicit = typeof metadata.simulationKind === "string" ? metadata.simulationKind : null;
  if (explicit === "success" || explicit === "failure" || explicit === "approval") return explicit;

  const metadataKind = typeof metadata.kind === "string" ? metadata.kind.toLocaleLowerCase() : "";
  if (metadataKind === "simulation-success") return "success";
  if (metadataKind === "simulation-failure") return "failure";
  if (metadataKind === "simulation-approval") return "approval";

  // Legacy tasks created before simulationKind was persisted can still be
  // recognised from stable source/agent/title fields after restart recovery.
  const isSimulator = task.agentId === "phase8-simulator"
    || task.source.toLocaleLowerCase() === "phase 8 simulator"
    || task.agentLabel?.toLocaleLowerCase() === "simulation agent";
  if (!isSimulator) return null;
  const title = task.title.toLocaleLowerCase();
  if (title.includes("approval request")) return "approval";
  if (title.includes("failure-handling") || title.includes("failure test")) return "failure";
  if (title.includes("five-step success") || title.includes("success test")) return "success";
  return null;
}

function createId(prefix: string): string {
  try {
    return `${prefix}-${crypto.randomUUID()}`;
  } catch {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => window.setTimeout(resolve, milliseconds));
}
