import type {
  CreateTaskInput,
  TaskRecord,
  TaskSnapshot,
  TaskStatus,
} from "../../tasks/models/TaskTypes";
import type { AgentRunHandle, AgentTaskRequest } from "../models/AgentTypes";
import { AgentConnectorRuntime, type AgentRunOptions } from "./AgentConnectorRuntime";

export interface AgentTaskHandle {
  readonly task: TaskRecord;
  readonly run: AgentRunHandle;
}

export interface AgentTaskTransitionPatch {
  readonly progress?: number;
  readonly currentStep?: string | null;
  readonly errorCode?: string | null;
  readonly errorMessage?: string | null;
  readonly resultSummary?: string | null;
}

/** Minimal port implemented by the existing Phase 8 TaskService. */
export interface AgentTaskServicePort {
  getSnapshot(): TaskSnapshot;
  create(input: CreateTaskInput): Promise<TaskRecord>;
  transition(id: string, status: TaskStatus, patch?: AgentTaskTransitionPatch): Promise<TaskRecord>;
}

/**
 * Adapts normalized agent stream events into the Phase 8 persistent task state
 * machine. Agents never write SQLite directly and never depend on the UI.
 */
export class AgentTaskBridge {
  constructor(
    private readonly runtime: AgentConnectorRuntime,
    private readonly tasks: AgentTaskServicePort,
  ) {}

  async executeAsTask(
    agentId: string,
    request: AgentTaskRequest,
    taskInput: Omit<CreateTaskInput, "agentId">,
    runOptions: AgentRunOptions = {},
  ): Promise<AgentTaskHandle> {
    const task = await this.tasks.create({
      ...taskInput,
      agentId,
      metadata: {
        kind: "agent-connector-task",
        conversationTask: false,
        celebrateOnComplete: false,
        connectorAgentId: agentId,
        ...taskInput.metadata,
      },
    });
    await this.tasks.transition(task.id, "queued", { currentStep: "Waiting for agent connector" });
    try {
      const run = this.runtime.start(agentId, { ...request, id: request.id ?? task.id }, runOptions);
      void this.mirror(task.id, run);
      return { task, run };
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      await this.tasks.transition(task.id, "failed", {
        currentStep: "Agent connector rejected the task",
        errorCode: "agent-start-failed",
        errorMessage: message,
      });
      throw caught;
    }
  }

  private async mirror(taskId: string, run: AgentRunHandle): Promise<void> {
    try {
      for await (const event of run.events) {
        switch (event.type) {
          case "accepted":
            await this.transitionSafely(taskId, "queued", { currentStep: event.message ?? "Agent accepted the task" });
            break;
          case "started":
            await this.transitionSafely(taskId, "running", { progress: 1, currentStep: event.message ?? "Agent started" });
            break;
          case "progress":
            await this.ensureRunning(taskId, event.step ?? event.message ?? "Agent is working");
            await this.transitionSafely(taskId, "running", {
              progress: event.progress,
              currentStep: event.step ?? event.message ?? "Agent is working",
            });
            break;
          case "message":
            await this.ensureRunning(taskId, event.text.slice(0, 240));
            await this.transitionSafely(taskId, "running", { currentStep: event.text.slice(0, 240) });
            break;
          case "artifact":
            await this.ensureRunning(taskId, `Created ${event.artifact.name}`);
            await this.transitionSafely(taskId, "running", { currentStep: `Created ${event.artifact.name}` });
            break;
          case "waiting-for-user":
            await this.transitionSafely(taskId, "waiting-for-user", { currentStep: event.prompt });
            break;
          case "completed":
            await this.ensureRunning(taskId, "Finalizing agent result");
            await this.transitionSafely(taskId, "completed", {
              progress: 100,
              currentStep: "Agent task completed",
              resultSummary: event.summary,
            });
            break;
          case "failed":
            await this.transitionSafely(taskId, "failed", {
              currentStep: "Agent task failed",
              errorCode: event.code,
              errorMessage: event.message,
            });
            break;
          case "cancelled":
            await this.transitionSafely(taskId, "cancelled", { currentStep: event.reason ?? "Agent task cancelled" });
            break;
          case "heartbeat":
            break;
        }
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      await this.transitionSafely(taskId, "failed", {
        currentStep: "Agent event bridge failed",
        errorCode: "agent-task-bridge",
        errorMessage: message,
      }).catch(() => undefined);
    }
  }

  private async ensureRunning(taskId: string, currentStep: string): Promise<void> {
    const status = this.currentStatus(taskId);
    if (status === "waiting-for-user" || status === "paused" || status === "interrupted") {
      await this.transitionSafely(taskId, "running", { currentStep });
    }
  }

  private currentStatus(taskId: string): TaskStatus | null {
    return this.tasks.getSnapshot().tasks.find(task => task.id === taskId)?.status ?? null;
  }

  private async transitionSafely(
    taskId: string,
    status: TaskStatus,
    patch: AgentTaskTransitionPatch,
  ): Promise<void> {
    const current = this.currentStatus(taskId);
    if (current === "completed" || current === "failed" || current === "cancelled") return;
    await this.tasks.transition(taskId, status, patch);
  }
}
