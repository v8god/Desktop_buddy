export type AgentExecutionMode =
  | "in-process"
  | "http"
  | "tauri-command"
  | "plugin";

export type AgentIsolationLevel =
  | "trusted-in-process"
  | "restricted-process"
  | "sandboxed-process"
  | "remote";

export type AgentHealthStatus =
  | "unknown"
  | "healthy"
  | "degraded"
  | "unavailable"
  | "misconfigured";

export type AgentConfigurationFieldType =
  | "string"
  | "number"
  | "boolean"
  | "select"
  | "secret-reference";

export interface AgentCapabilityDescriptor {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly supportsStreaming?: boolean;
  readonly supportsCancellation?: boolean;
  readonly inputKinds?: readonly string[];
  readonly outputKinds?: readonly string[];
}

export interface AgentConfigurationField {
  readonly key: string;
  readonly label: string;
  readonly description?: string;
  readonly type: AgentConfigurationFieldType;
  readonly required?: boolean;
  readonly defaultValue?: string | number | boolean;
  readonly options?: readonly string[];
}

export interface AgentManifest {
  readonly id: string;
  readonly label: string;
  readonly version: string;
  readonly description: string;
  readonly capabilities: readonly AgentCapabilityDescriptor[];
  readonly executionMode: AgentExecutionMode;
  readonly isolation: AgentIsolationLevel;
  readonly configuration?: readonly AgentConfigurationField[];
  readonly maximumConcurrency?: number;
  readonly defaultTimeoutMs?: number;
  readonly tags?: readonly string[];
}

export interface AgentConfigurationSnapshot {
  readonly agentId: string;
  readonly publicValues: Readonly<Record<string, unknown>>;
  readonly secretReferences: Readonly<Record<string, string>>;
  readonly configured: boolean;
  readonly validationErrors: readonly string[];
  readonly updatedAt: number;
}

export interface AgentSecretAccessor {
  read(fieldKey: string): Promise<string>;
  has(fieldKey: string): boolean;
}

export interface AgentExecutionConfiguration {
  readonly publicValues: Readonly<Record<string, unknown>>;
  readonly secretReferences: Readonly<Record<string, string>>;
  readonly secrets: AgentSecretAccessor;
}

export interface AgentExecutionContext {
  readonly configuration: AgentExecutionConfiguration;
  readonly signal: AbortSignal;
  readonly runId: string;
  readonly startedAt: number;
}

export interface AgentTaskRequest {
  readonly id?: string;
  readonly input: unknown;
  readonly requestedCapabilities: readonly string[];
  readonly context?: Readonly<Record<string, unknown>>;
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly parentTaskId?: string | null;
}

export interface AgentArtifact {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly uri?: string;
  readonly mimeType?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export type AgentStreamEvent =
  | {
    readonly type: "accepted";
    readonly runId: string;
    readonly at: number;
    readonly message?: string;
  }
  | {
    readonly type: "started";
    readonly runId: string;
    readonly at: number;
    readonly message?: string;
  }
  | {
    readonly type: "progress";
    readonly runId: string;
    readonly at: number;
    readonly progress: number;
    readonly step?: string;
    readonly message?: string;
  }
  | {
    readonly type: "message";
    readonly runId: string;
    readonly at: number;
    readonly role: "agent" | "system";
    readonly text: string;
  }
  | {
    readonly type: "artifact";
    readonly runId: string;
    readonly at: number;
    readonly artifact: AgentArtifact;
  }
  | {
    readonly type: "waiting-for-user";
    readonly runId: string;
    readonly at: number;
    readonly prompt: string;
    readonly choices?: readonly string[];
  }
  | {
    readonly type: "heartbeat";
    readonly runId: string;
    readonly at: number;
  }
  | {
    readonly type: "completed";
    readonly runId: string;
    readonly at: number;
    readonly summary: string;
    readonly output?: unknown;
    readonly artifacts?: readonly AgentArtifact[];
  }
  | {
    readonly type: "failed";
    readonly runId: string;
    readonly at: number;
    readonly code: string;
    readonly message: string;
    readonly retryable: boolean;
  }
  | {
    readonly type: "cancelled";
    readonly runId: string;
    readonly at: number;
    readonly reason?: string;
  };

export interface AgentRunResult {
  readonly runId: string;
  readonly agentId: string;
  readonly status: "completed" | "failed" | "cancelled";
  readonly summary: string;
  readonly output?: unknown;
  readonly artifacts: readonly AgentArtifact[];
  readonly errorCode?: string;
  readonly retryable?: boolean;
  readonly startedAt: number;
  readonly finishedAt: number;
}

export interface AgentHealthReport {
  readonly agentId: string;
  readonly status: AgentHealthStatus;
  readonly checkedAt: number;
  readonly latencyMs: number;
  readonly detail: string;
  readonly capabilities: readonly string[];
}

export interface AgentConnector {
  readonly manifest: AgentManifest;
  configure?(configuration: AgentExecutionConfiguration): Promise<void> | void;
  healthCheck(context: AgentExecutionContext): Promise<AgentHealthReport>;
  execute(
    request: AgentTaskRequest,
    context: AgentExecutionContext,
  ): AsyncIterable<AgentStreamEvent>;
  dispose?(): Promise<void> | void;
}

export interface AgentRegistryEntry {
  readonly manifest: AgentManifest;
  readonly registeredAt: number;
  readonly health: AgentHealthReport | null;
}

export interface AgentRegistrySnapshot {
  readonly agents: readonly AgentRegistryEntry[];
}

export interface AgentRunHandle {
  readonly runId: string;
  readonly agentId: string;
  readonly events: AsyncIterable<AgentStreamEvent>;
  readonly result: Promise<AgentRunResult>;
  cancel(reason?: string): void;
}

export interface AgentRuntimeSnapshot {
  readonly activeRuns: readonly {
    readonly runId: string;
    readonly agentId: string;
    readonly startedAt: number;
  }[];
  readonly health: readonly AgentHealthReport[];
}

export interface AgentRuntimeEvents {
  readonly "agent:registered": { readonly agentId: string; readonly at: number };
  readonly "agent:unregistered": { readonly agentId: string; readonly at: number };
  readonly "agent:health": AgentHealthReport;
  readonly "run:event": { readonly agentId: string; readonly event: AgentStreamEvent };
  readonly "run:started": { readonly runId: string; readonly agentId: string; readonly at: number };
  readonly "run:finished": AgentRunResult;
}
