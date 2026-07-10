import type {
  AgentConnector,
  AgentExecutionContext,
  AgentHealthReport,
  AgentManifest,
  AgentStreamEvent,
  AgentTaskRequest,
} from "../models/AgentTypes";

export type FunctionAgentHandler = (
  request: AgentTaskRequest,
  context: AgentExecutionContext,
) => AsyncIterable<AgentStreamEvent>;

/** Lightweight adapter for registering future in-process agents without
 * creating a new connector class for every implementation. */
export class FunctionAgentConnector implements AgentConnector {
  constructor(
    readonly manifest: AgentManifest,
    private readonly handler: FunctionAgentHandler,
    private readonly healthHandler?: (context: AgentExecutionContext) => Promise<AgentHealthReport>,
  ) {}

  healthCheck(context: AgentExecutionContext): Promise<AgentHealthReport> {
    if (this.healthHandler) return this.healthHandler(context);
    return Promise.resolve({
      agentId: this.manifest.id,
      status: "healthy",
      checkedAt: Date.now(),
      latencyMs: 0,
      detail: "In-process connector is available.",
      capabilities: this.manifest.capabilities.map(capability => capability.id),
    });
  }

  execute(request: AgentTaskRequest, context: AgentExecutionContext): AsyncIterable<AgentStreamEvent> {
    return this.handler(request, context);
  }
}
