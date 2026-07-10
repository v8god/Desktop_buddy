import type { AgentExecutionMode, AgentIsolationLevel } from "../../agents/models/AgentTypes";

export type PermissionDecision = "allow" | "ask" | "deny";
export type PermissionRisk = "low" | "medium" | "high" | "critical";
export type PermissionGrantLifetime = "once" | "task" | "session";
export type PermissionScopeKind = "none" | "path" | "domain" | "command" | "window";

export interface PermissionScope {
  readonly kind: PermissionScopeKind;
  readonly values: readonly string[];
  readonly access?: "read" | "write" | "execute" | "control" | "capture";
  readonly recursive?: boolean;
}

export interface ScopedPermissionGrant {
  readonly id: string;
  readonly agentId: string;
  readonly capabilities: readonly string[];
  readonly scope: PermissionScope | null;
  readonly lifetime: PermissionGrantLifetime;
  readonly remainingUses: number | null;
  readonly runId: string | null;
  readonly createdAt: number;
  readonly expiresAt: number;
}

export interface CapabilityPermissionPolicy {
  readonly capability: string;
  readonly decision: PermissionDecision;
  readonly risk: PermissionRisk;
  readonly reason: string;
}

export interface AgentPermissionRequest {
  readonly requestId: string;
  readonly agentId: string;
  readonly runId: string;
  readonly capabilities: readonly string[];
  readonly executionMode: AgentExecutionMode;
  readonly isolation: AgentIsolationLevel;
  readonly taskLabel?: string;
  readonly scope?: PermissionScope | null;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface PermissionEvaluation {
  readonly decision: PermissionDecision;
  readonly allowed: readonly string[];
  readonly approvalRequired: readonly string[];
  readonly denied: readonly string[];
  readonly reasons: readonly string[];
  readonly scope: PermissionScope | null;
  readonly consumedGrantIds: readonly string[];
}

export interface PendingPermissionRequest {
  readonly request: AgentPermissionRequest;
  readonly evaluation: PermissionEvaluation;
  readonly createdAt: number;
  readonly expiresAt: number;
}

export interface SecurityAuditEvent {
  readonly id: string;
  readonly at: number;
  readonly category: "permission" | "emergency-stop" | "agent-run" | "configuration" | "untrusted-content" | "sandbox";
  readonly action: string;
  readonly outcome: "allowed" | "approval-required" | "denied" | "started" | "completed" | "failed" | "cancelled" | "detected";
  readonly agentId?: string;
  readonly runId?: string;
  readonly detail: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly sequence?: number;
}

export interface EmergencyStopState {
  readonly engaged: boolean;
  readonly reason: string | null;
  readonly engagedAt: number | null;
}


export type ContentTrustLevel =
  | "trusted-local"
  | "user-provided"
  | "authenticated-connector"
  | "external-untrusted"
  | "unknown";

export interface ContentProvenanceLabel {
  readonly source: string;
  readonly trust: ContentTrustLevel;
  readonly uri?: string | null;
  readonly domain?: string | null;
  readonly connectorId?: string | null;
  readonly capturedAt?: number;
}

export interface UntrustedContentReport {
  readonly id: string;
  readonly source: string;
  readonly provenance: ContentProvenanceLabel;
  readonly risk: "none" | "low" | "medium" | "high" | "critical";
  readonly signals: readonly string[];
  readonly safeText: string;
  readonly inspectedAt: number;
}

export interface SandboxExecutionRequest {
  readonly executable: string;
  readonly args: readonly string[];
  readonly cwd: string | null;
  readonly environmentKeys: readonly string[];
  readonly allowedPaths: readonly string[];
  readonly allowedDomains: readonly string[];
  readonly timeoutMs: number;
  readonly useShell: boolean;
}

export interface SandboxEvaluation {
  readonly allowed: boolean;
  readonly reasons: readonly string[];
  readonly normalizedExecutable: string;
  readonly normalizedCwd: string | null;
  readonly timeoutMs: number;
}

export interface AgentSecurityGate {
  authorize(request: AgentPermissionRequest): PermissionEvaluation;
  record(event: Omit<SecurityAuditEvent, "id" | "at">): void;
  emergencyState(): EmergencyStopState;
  completeRun?(runId: string): void;
}


export interface NativeSecuritySnapshot {
  readonly auditEvents: readonly SecurityAuditEvent[];
  readonly emergencyStop: EmergencyStopState;
  readonly databasePath: string;
}

export interface RestrictedProcessRequest {
  readonly runId: string;
  readonly executable: string;
  readonly args: readonly string[];
  readonly cwd: string | null;
  readonly allowedPaths: readonly string[];
  readonly timeoutMs: number;
  readonly agentId?: string | null;
  readonly taskLabel?: string | null;
}

export interface RestrictedProcessSnapshot {
  readonly runId: string;
  readonly status: "running" | "completed" | "failed" | "cancelled" | "timed-out";
  readonly executable: string;
  readonly args: readonly string[];
  readonly cwd: string | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly startedAt: number;
  readonly finishedAt: number | null;
  readonly error: string | null;
  readonly timedOut: boolean;
  readonly cancelled: boolean;
}
