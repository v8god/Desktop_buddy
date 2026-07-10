import { TypedEventBus } from "../../app/events/TypedEventBus";
import { AgentConfigurationBoundary } from "../config/AgentConfigurationBoundary";
import type { AgentSecurityGate } from "../../security/models/SecurityTypes";
import { AgentPermissionRequiredError } from "../../security/services/AgentSecurityGateService";
import type { PermissionScope } from "../../security/models/SecurityTypes";
import type { UntrustedContentGuard } from "../../security/services/UntrustedContentGuard";
import type {
  AgentArtifact,
  AgentHealthReport,
  AgentRunHandle,
  AgentRunResult,
  AgentRuntimeEvents,
  AgentRuntimeSnapshot,
  AgentStreamEvent,
  AgentTaskRequest,
} from "../models/AgentTypes";
import { AgentRegistry } from "./AgentRegistry";
import { AsyncEventQueue } from "./AsyncEventQueue";

interface ActiveRun {
  readonly runId: string;
  readonly agentId: string;
  readonly startedAt: number;
  readonly controller: AbortController;
  readonly queue: AsyncEventQueue<AgentStreamEvent>;
}

export interface AgentRunOptions {
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export class AgentConnectorRuntime {
  readonly events = new TypedEventBus<AgentRuntimeEvents>();
  readonly registry: AgentRegistry;
  private readonly active = new Map<string, ActiveRun>();
  private readonly health = new Map<string, AgentHealthReport>();

  constructor(
    private readonly configuration: AgentConfigurationBoundary,
    private readonly security?: AgentSecurityGate,
    private readonly untrustedContent?: UntrustedContentGuard,
  ) {
    this.registry = new AgentRegistry(this.events);
  }

  snapshot(): AgentRuntimeSnapshot {
    return {
      activeRuns: [...this.active.values()].map(run => ({
        runId: run.runId,
        agentId: run.agentId,
        startedAt: run.startedAt,
      })),
      health: [...this.health.values()],
    };
  }

  async checkHealth(agentId: string, timeoutMs = 8_000): Promise<AgentHealthReport> {
    const connector = this.registry.get(agentId);
    if (!connector) throw new Error(`Agent ${agentId} is not registered.`);
    const runId = createId("health");
    const controller = new AbortController();
    const timeout = globalThis.setTimeout(() => controller.abort("Health check timed out."), timeoutMs);
    const startedAt = Date.now();
    try {
      const config = await this.configuration.createExecutionConfiguration(connector.manifest);
      const report = await connector.healthCheck({
        configuration: config,
        signal: controller.signal,
        runId,
        startedAt,
      });
      const normalized: AgentHealthReport = {
        ...report,
        agentId,
        checkedAt: Date.now(),
        latencyMs: Math.max(0, Date.now() - startedAt),
        capabilities: connector.manifest.capabilities.map(capability => capability.id),
      };
      this.health.set(agentId, normalized);
      this.registry.setHealth(normalized);
      return normalized;
    } catch (caught) {
      const report: AgentHealthReport = {
        agentId,
        status: controller.signal.aborted ? "unavailable" : "misconfigured",
        checkedAt: Date.now(),
        latencyMs: Math.max(0, Date.now() - startedAt),
        detail: conciseError(caught),
        capabilities: connector.manifest.capabilities.map(capability => capability.id),
      };
      this.health.set(agentId, report);
      this.registry.setHealth(report);
      return report;
    } finally {
      globalThis.clearTimeout(timeout);
    }
  }

  start(agentId: string, request: AgentTaskRequest, options: AgentRunOptions = {}): AgentRunHandle {
    const securedRequest = this.untrustedContent?.prepareRequest(request) ?? request;
    const connector = this.registry.get(agentId);
    if (!connector) throw new Error(`Agent ${agentId} is not registered.`);
    validateCapabilities(connector.manifest.capabilities.map(item => item.id), securedRequest.requestedCapabilities);
    const runId = securedRequest.id?.trim() || createId("agent-run");
    if (this.active.has(runId)) throw new Error(`Agent run ${runId} already exists.`);
    if (this.security) {
      const permissionRequest = {
        requestId: createId("permission"),
        agentId,
        runId,
        capabilities: securedRequest.requestedCapabilities,
        executionMode: connector.manifest.executionMode,
        isolation: connector.manifest.isolation,
        taskLabel: typeof securedRequest.metadata?.title === "string" ? securedRequest.metadata.title : undefined,
        scope: permissionScopeFromMetadata(securedRequest.metadata?.permissionScope),
        metadata: securedRequest.metadata,
      } as const;
      const evaluation = this.security.authorize(permissionRequest);
      if (evaluation.decision === "deny") {
        throw new Error(`Agent permission denied: ${evaluation.denied.join(", ") || evaluation.reasons.join(" ")}`);
      }
      if (evaluation.decision === "ask") {
        throw new AgentPermissionRequiredError(permissionRequest, evaluation);
      }
    }
    const maximumConcurrency = connector.manifest.maximumConcurrency ?? 1;
    const activeForAgent = [...this.active.values()].filter(run => run.agentId === agentId).length;
    if (activeForAgent >= maximumConcurrency) {
      throw new Error(`Agent ${agentId} is busy (${activeForAgent}/${maximumConcurrency}).`);
    }

    const controller = new AbortController();
    const queue = new AsyncEventQueue<AgentStreamEvent>();
    const startedAt = Date.now();
    const active: ActiveRun = { runId, agentId, startedAt, controller, queue };
    this.active.set(runId, active);
    const timeoutMs = clampTimeout(options.timeoutMs ?? connector.manifest.defaultTimeoutMs ?? 120_000);
    const timeout = globalThis.setTimeout(() => controller.abort("Agent run timed out."), timeoutMs);
    const externalAbort = () => controller.abort(options.signal?.reason ?? "External cancellation.");
    options.signal?.addEventListener("abort", externalAbort, { once: true });

    let resolveResult!: (result: AgentRunResult) => void;
    const result = new Promise<AgentRunResult>(resolve => { resolveResult = resolve; });
    const handle: AgentRunHandle = {
      runId,
      agentId,
      events: queue,
      result,
      cancel: reason => controller.abort(reason ?? "Cancelled by user."),
    };

    this.events.emit("run:started", { runId, agentId, at: startedAt });
    this.security?.record({
      category: "agent-run",
      action: "agent-run-started",
      outcome: "started",
      agentId,
      runId,
      detail: `Agent run started with capabilities: ${securedRequest.requestedCapabilities.join(", ")}.`,
    });
    void this.executeRun(connector, securedRequest, active, resolveResult).finally(() => {
      globalThis.clearTimeout(timeout);
      options.signal?.removeEventListener("abort", externalAbort);
    });
    return handle;
  }

  cancel(runId: string, reason?: string): void {
    this.active.get(runId)?.controller.abort(reason ?? "Cancelled by user.");
  }

  cancelAll(reason = "Emergency stop engaged."): void {
    for (const run of this.active.values()) run.controller.abort(reason);
  }

  private async executeRun(
    connector: NonNullable<ReturnType<AgentRegistry["get"]>>,
    request: AgentTaskRequest,
    active: ActiveRun,
    resolveResult: (result: AgentRunResult) => void,
  ): Promise<void> {
    const { runId, agentId, controller, queue, startedAt } = active;
    const artifacts: AgentArtifact[] = [];
    let startedEmitted = false;
    let terminal: AgentStreamEvent | null = null;
    const emit = (event: AgentStreamEvent) => {
      queue.push(event);
      this.events.emit("run:event", { agentId, event });
    };

    emit({ type: "accepted", runId, at: Date.now(), message: "Agent request accepted." });
    try {
      const configuration = await this.configuration.createExecutionConfiguration(connector.manifest);
      await connector.configure?.(configuration);
      const context = { configuration, signal: controller.signal, runId, startedAt };
      for await (const rawEvent of connector.execute({ ...request, id: runId }, context)) {
        if (controller.signal.aborted) break;
        const event = normalizeEvent(rawEvent, runId);
        if (event.type === "accepted") continue;
        if (event.type === "started") {
          startedEmitted = true;
        } else if (!startedEmitted && event.type !== "heartbeat") {
          const started: AgentStreamEvent = { type: "started", runId, at: Date.now() };
          emit(started);
          startedEmitted = true;
        }
        if (event.type === "artifact") artifacts.push(event.artifact);
        emit(event);
        if (isTerminal(event)) {
          terminal = event;
          break;
        }
      }
      if (controller.signal.aborted) {
        terminal = {
          type: "cancelled",
          runId,
          at: Date.now(),
          reason: stringReason(controller.signal.reason),
        };
        emit(terminal);
      } else if (!terminal) {
        terminal = {
          type: "completed",
          runId,
          at: Date.now(),
          summary: "Agent completed without an explicit terminal event.",
          artifacts,
        };
        emit(terminal);
      }
    } catch (caught) {
      terminal = controller.signal.aborted
        ? {
          type: "cancelled",
          runId,
          at: Date.now(),
          reason: stringReason(controller.signal.reason),
        }
        : {
          type: "failed",
          runId,
          at: Date.now(),
          code: "agent-execution-error",
          message: conciseError(caught),
          retryable: false,
        };
      emit(terminal);
    } finally {
      const finishedAt = Date.now();
      const result = resultFromTerminal(agentId, runId, startedAt, finishedAt, terminal, artifacts);
      this.active.delete(runId);
      queue.close();
      this.events.emit("run:finished", result);
      this.security?.record({
        category: "agent-run",
        action: "agent-run-finished",
        outcome: result.status === "completed" ? "completed" : result.status === "cancelled" ? "cancelled" : "failed",
        agentId,
        runId,
        detail: result.summary.slice(0, 4_000),
      });
      this.security?.completeRun?.(runId);
      resolveResult(result);
    }
  }
}

function normalizeEvent(event: AgentStreamEvent, runId: string): AgentStreamEvent {
  const at = Number.isFinite(event.at) ? event.at : Date.now();
  switch (event.type) {
    case "progress": return { ...event, runId, at, progress: clamp(event.progress, 0, 100) };
    case "message": return { ...event, runId, at, text: event.text.slice(0, 20_000) };
    case "completed": return { ...event, runId, at, summary: event.summary.slice(0, 4_000) };
    case "failed": return { ...event, runId, at, code: event.code.slice(0, 120), message: event.message.slice(0, 4_000) };
    default: return { ...event, runId, at } as AgentStreamEvent;
  }
}

function resultFromTerminal(
  agentId: string,
  runId: string,
  startedAt: number,
  finishedAt: number,
  terminal: AgentStreamEvent | null,
  artifacts: readonly AgentArtifact[],
): AgentRunResult {
  if (terminal?.type === "completed") {
    return {
      runId,
      agentId,
      status: "completed",
      summary: terminal.summary,
      output: terminal.output,
      artifacts: terminal.artifacts ?? artifacts,
      startedAt,
      finishedAt,
    };
  }
  if (terminal?.type === "cancelled") {
    return {
      runId,
      agentId,
      status: "cancelled",
      summary: terminal.reason ?? "Agent run cancelled.",
      artifacts,
      startedAt,
      finishedAt,
    };
  }
  return {
    runId,
    agentId,
    status: "failed",
    summary: terminal?.type === "failed" ? terminal.message : "Agent run failed.",
    artifacts,
    errorCode: terminal?.type === "failed" ? terminal.code : "agent-run-failed",
    retryable: terminal?.type === "failed" ? terminal.retryable : false,
    startedAt,
    finishedAt,
  };
}

function permissionScopeFromMetadata(value: unknown): PermissionScope | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Partial<PermissionScope>;
  if (!["none", "path", "domain", "command", "window"].includes(item.kind ?? "")) return null;
  if (!Array.isArray(item.values) || !item.values.every(entry => typeof entry === "string")) return null;
  return {
    kind: item.kind as PermissionScope["kind"],
    values: item.values,
    access: ["read", "write", "execute", "control", "capture"].includes(item.access ?? "")
      ? item.access as PermissionScope["access"]
      : undefined,
    recursive: item.recursive === true,
  };
}

function validateCapabilities(available: readonly string[], required: readonly string[]): void {
  const supported = new Set(available);
  const missing = required.filter(capability => !supported.has(capability));
  if (missing.length > 0) throw new Error(`Agent lacks required capabilities: ${missing.join(", ")}.`);
}

function isTerminal(event: AgentStreamEvent): boolean {
  return event.type === "completed" || event.type === "failed" || event.type === "cancelled";
}

function createId(prefix: string): string {
  try {
    return `${prefix}-${crypto.randomUUID()}`;
  } catch {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function clampTimeout(value: number): number {
  return Math.max(1_000, Math.min(30 * 60_000, Math.round(value)));
}

function conciseError(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught);
}

function stringReason(reason: unknown): string {
  return typeof reason === "string" && reason.trim() ? reason : "Agent run cancelled.";
}
