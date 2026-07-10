import type {
  AgentPermissionRequest,
  AgentSecurityGate,
  PendingPermissionRequest,
  PermissionEvaluation,
  PermissionGrantLifetime,
} from "../models/SecurityTypes";
import { EmergencyStopService } from "./EmergencyStopService";
import { PermissionPolicyService, scopeLabel } from "./PermissionPolicyService";
import { SecurityAuditService } from "./SecurityAuditService";

const PENDING_REQUEST_TTL_MS = 10 * 60_000;

export class AgentPermissionRequiredError extends Error {
  constructor(
    readonly request: AgentPermissionRequest,
    readonly evaluation: PermissionEvaluation,
  ) {
    super(`Permission approval is required for: ${evaluation.approvalRequired.join(", ")}.`);
    this.name = "AgentPermissionRequiredError";
  }
}

type PendingListener = () => void;

export class AgentSecurityGateService implements AgentSecurityGate {
  private readonly pending = new Map<string, PendingPermissionRequest>();
  private readonly listeners = new Set<PendingListener>();

  constructor(
    readonly policies: PermissionPolicyService,
    readonly audit: SecurityAuditService,
    readonly emergencyStop: EmergencyStopService,
  ) {}

  subscribePending(listener: PendingListener): () => void {
    this.listeners.add(listener);
    listener();
    return () => this.listeners.delete(listener);
  }

  listPending(): readonly PendingPermissionRequest[] {
    this.purgeExpiredPending();
    return [...this.pending.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  approveOnce(requestId: string): boolean {
    return this.approve(requestId, "once");
  }

  approveForTask(requestId: string): boolean {
    return this.approve(requestId, "task");
  }

  approveForSession(requestId: string): boolean {
    return this.approve(requestId, "session");
  }

  denyPending(requestId: string): boolean {
    this.purgeExpiredPending();
    const pending = this.pending.get(requestId);
    if (!pending) return false;
    this.pending.delete(requestId);
    this.audit.record({
      category: "permission",
      action: "permission-request-denied",
      outcome: "denied",
      agentId: pending.request.agentId,
      runId: pending.request.runId,
      detail: `Denied capabilities: ${pending.evaluation.approvalRequired.join(", ")} for ${scopeLabel(pending.request.scope ?? null)}.`,
      metadata: { requestId, capabilities: pending.evaluation.approvalRequired, scope: pending.request.scope ?? null },
    });
    this.emitPending();
    return true;
  }

  authorize(request: AgentPermissionRequest): PermissionEvaluation {
    this.purgeExpiredPending();
    const emergency = this.emergencyStop.getState();
    if (emergency.engaged) {
      const evaluation: PermissionEvaluation = {
        decision: "deny",
        allowed: [],
        approvalRequired: [],
        denied: [...request.capabilities],
        reasons: [emergency.reason ?? "Emergency stop is active."],
        scope: request.scope ?? null,
        consumedGrantIds: [],
      };
      this.removePendingForRun(request.runId);
      this.recordDecision(request, evaluation);
      return evaluation;
    }
    const evaluation = this.policies.evaluate(request);
    if (evaluation.decision === "ask") this.rememberPending(request, evaluation);
    else this.removePendingForRun(request.runId);
    this.recordDecision(request, evaluation);
    return evaluation;
  }

  record(event: Parameters<SecurityAuditService["record"]>[0]): void {
    this.audit.record(event);
  }

  emergencyState() {
    return this.emergencyStop.getState();
  }

  assertAuthorized(request: AgentPermissionRequest): PermissionEvaluation {
    const evaluation = this.authorize(request);
    if (evaluation.decision === "deny") {
      throw new Error(`Agent permission denied: ${evaluation.denied.join(", ") || evaluation.reasons.join(" ")}`);
    }
    if (evaluation.decision === "ask") throw new AgentPermissionRequiredError(request, evaluation);
    return evaluation;
  }

  completeRun(runId: string): void {
    this.removePendingForRun(runId);
    this.policies.revokeRunGrants(runId);
  }

  private approve(requestId: string, lifetime: PermissionGrantLifetime): boolean {
    this.purgeExpiredPending();
    const pending = this.pending.get(requestId);
    if (!pending) return false;
    try {
      if (lifetime === "once") {
        this.policies.grantOnce(
          pending.request.agentId,
          pending.evaluation.approvalRequired,
          pending.request.scope ?? null,
          pending.request.runId,
        );
      } else if (lifetime === "task") {
        this.policies.grantForTask(
          pending.request.agentId,
          pending.evaluation.approvalRequired,
          pending.request.scope ?? null,
          pending.request.runId,
        );
      } else {
        this.policies.grantForSession(
          pending.request.agentId,
          pending.evaluation.approvalRequired,
          pending.request.scope ?? null,
        );
      }
    } catch (caught) {
      this.audit.record({
        category: "permission",
        action: "permission-approval-rejected-by-scope-boundary",
        outcome: "denied",
        agentId: pending.request.agentId,
        runId: pending.request.runId,
        detail: caught instanceof Error ? caught.message : String(caught),
        metadata: { requestId, scope: pending.request.scope ?? null },
      });
      return false;
    }
    this.pending.delete(requestId);
    this.audit.record({
      category: "permission",
      action: `permission-approved-${lifetime}`,
      outcome: "allowed",
      agentId: pending.request.agentId,
      runId: pending.request.runId,
      detail: `Approved ${lifetime === "once" ? "for one retry" : lifetime === "task" ? "for this task run" : "for this app session"}: ${pending.evaluation.approvalRequired.join(", ")} scoped to ${scopeLabel(pending.request.scope ?? null)}.`,
      metadata: {
        requestId,
        capabilities: pending.evaluation.approvalRequired,
        scope: pending.request.scope ?? null,
        lifetime,
        expiresAt: Date.now() + (lifetime === "once" ? 5 * 60_000 : lifetime === "task" ? 30 * 60_000 : 8 * 60 * 60_000),
      },
    });
    this.emitPending();
    return true;
  }

  private rememberPending(request: AgentPermissionRequest, evaluation: PermissionEvaluation): void {
    this.removePendingForRun(request.runId);
    const createdAt = Date.now();
    this.pending.set(request.requestId, {
      request,
      evaluation,
      createdAt,
      expiresAt: createdAt + PENDING_REQUEST_TTL_MS,
    });
    this.emitPending();
  }

  private purgeExpiredPending(): void {
    const now = Date.now();
    let changed = false;
    for (const [requestId, pending] of this.pending) {
      if (pending.expiresAt > now) continue;
      this.pending.delete(requestId);
      changed = true;
      this.audit.record({
        category: "permission",
        action: "permission-request-expired",
        outcome: "denied",
        agentId: pending.request.agentId,
        runId: pending.request.runId,
        detail: `Permission request expired before approval: ${pending.evaluation.approvalRequired.join(", ")}.`,
        metadata: { requestId, expiresAt: pending.expiresAt },
      });
    }
    if (changed) this.emitPending();
  }

  private removePendingForRun(runId: string): void {
    let changed = false;
    for (const [requestId, pending] of this.pending) {
      if (pending.request.runId !== runId) continue;
      this.pending.delete(requestId);
      changed = true;
    }
    if (changed) this.emitPending();
  }

  private recordDecision(request: AgentPermissionRequest, evaluation: PermissionEvaluation): void {
    this.audit.record({
      category: "permission",
      action: "agent-run-authorize",
      outcome: evaluation.decision === "allow" ? "allowed" : evaluation.decision === "ask" ? "approval-required" : "denied",
      agentId: request.agentId,
      runId: request.runId,
      detail: `${evaluation.reasons.join(" ").slice(0, 3_600)} Scope: ${scopeLabel(evaluation.scope)}.`,
      metadata: {
        requestId: request.requestId,
        requestedCapabilities: request.capabilities,
        allowed: evaluation.allowed,
        approvalRequired: evaluation.approvalRequired,
        denied: evaluation.denied,
        scope: evaluation.scope,
        consumedGrantIds: evaluation.consumedGrantIds,
      },
    });
  }

  private emitPending(): void {
    for (const listener of this.listeners) listener();
  }
}
