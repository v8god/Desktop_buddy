import type {
  AgentConnector,
  AgentExecutionContext,
  AgentHealthReport,
  AgentManifest,
  AgentStreamEvent,
  AgentTaskRequest,
} from "../models/AgentTypes";

export class EchoAgentConnector implements AgentConnector {
  readonly manifest: AgentManifest = {
    id: "desktop-buddy.echo",
    label: "Phase Alpha Echo Agent",
    version: "1.0.0",
    description: "Deterministic connector used to validate registry, streaming, health and cancellation.",
    executionMode: "in-process",
    isolation: "trusted-in-process",
    maximumConcurrency: 2,
    defaultTimeoutMs: 10_000,
    capabilities: [{
      id: "text.echo",
      label: "Echo text",
      description: "Returns supplied text through normalized progress and completion events.",
      supportsStreaming: true,
      supportsCancellation: true,
      inputKinds: ["text"],
      outputKinds: ["text"],
    }],
    configuration: [{
      key: "prefix",
      label: "Echo prefix",
      type: "string",
      defaultValue: "Echo",
    }],
    tags: ["phase-alpha", "self-test"],
  };

  async healthCheck(context: AgentExecutionContext): Promise<AgentHealthReport> {
    if (context.signal.aborted) throw new Error("Health check was cancelled.");
    return {
      agentId: this.manifest.id,
      status: "healthy",
      checkedAt: Date.now(),
      latencyMs: 0,
      detail: "Echo connector is healthy.",
      capabilities: ["text.echo"],
    };
  }

  async *execute(request: AgentTaskRequest, context: AgentExecutionContext): AsyncIterable<AgentStreamEvent> {
    const input = typeof request.input === "string" ? request.input : JSON.stringify(request.input);
    const prefix = typeof context.configuration.publicValues.prefix === "string"
      ? context.configuration.publicValues.prefix
      : "Echo";
    yield { type: "started", runId: context.runId, at: Date.now(), message: "Echo agent started." };
    await delay(5, context.signal);
    yield { type: "progress", runId: context.runId, at: Date.now(), progress: 50, step: "Preparing echo" };
    await delay(5, context.signal);
    yield { type: "message", runId: context.runId, at: Date.now(), role: "agent", text: `${prefix}: ${input}` };
    yield {
      type: "completed",
      runId: context.runId,
      at: Date.now(),
      summary: `${prefix}: ${input}`,
      output: { text: input },
    };
  }
}

function delay(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("Agent run cancelled."));
      return;
    }
    const timeout = globalThis.setTimeout(resolve, milliseconds);
    signal.addEventListener("abort", () => {
      globalThis.clearTimeout(timeout);
      reject(new Error("Agent run cancelled."));
    }, { once: true });
  });
}
