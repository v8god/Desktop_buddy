import { createSecuritySystem } from "../createSecuritySystem";

export interface NativeSecurityBoundarySelfTestResult {
  readonly checks: readonly string[];
  readonly auditEvents: number;
  readonly finalGrantCount: number;
}

export function runNativeSecurityBoundarySelfTest(): NativeSecurityBoundarySelfTestResult {
  const security = createSecuritySystem();
  const checks: string[] = [];
  const request = {
    requestId: "delta3-task-permission",
    agentId: "delta3-terminal-agent",
    runId: "delta3-run-a",
    capabilities: ["shell-execute"],
    executionMode: "tauri-command" as const,
    isolation: "restricted-process" as const,
    taskLabel: "Delta.3 task-bound permission test",
    scope: { kind: "command", values: ["node --version"], access: "execute" } as const,
  };

  const initial = security.gate.authorize(request);
  if (initial.decision !== "ask") throw new Error("Task-bound command did not require approval.");
  if (!security.gate.approveForTask(request.requestId)) throw new Error("Task-bound approval failed.");
  const sameRun = security.gate.authorize({ ...request, requestId: "delta3-task-retry" });
  if (sameRun.decision !== "allow") throw new Error("Task-bound approval did not authorize the same run.");
  checks.push("task-grant-authorizes-same-run");

  const otherRun = security.gate.authorize({ ...request, requestId: "delta3-other-run", runId: "delta3-run-b" });
  if (otherRun.decision !== "ask") throw new Error("Task-bound approval leaked to another run.");
  security.gate.denyPending("delta3-other-run");
  checks.push("task-grant-does-not-leak");

  security.gate.completeRun("delta3-run-a");
  const afterCompletion = security.gate.authorize({ ...request, requestId: "delta3-after-completion" });
  if (afterCompletion.decision !== "ask") throw new Error("Task-bound grant remained after the run completed.");
  security.gate.denyPending("delta3-after-completion");
  checks.push("task-grant-revoked-on-completion");

  const sessionRequest = {
    ...request,
    requestId: "delta3-session-request",
    runId: "delta3-session-run-a",
  };
  security.gate.authorize(sessionRequest);
  if (!security.gate.approveForSession(sessionRequest.requestId)) throw new Error("Session approval failed.");
  const anotherSessionRun = security.gate.authorize({ ...sessionRequest, requestId: "delta3-session-retry", runId: "delta3-session-run-b" });
  if (anotherSessionRun.decision !== "allow") throw new Error("Session approval did not cover another run for the same agent and scope.");
  checks.push("session-grant-remains-agent-scoped");

  const grants = security.policies.listTemporaryGrants();
  if (grants.some(grant => !Number.isFinite(grant.expiresAt) || grant.expiresAt <= grant.createdAt)) {
    throw new Error("Temporary grant expiry was not assigned.");
  }
  checks.push("grant-expiry-assigned");

  return {
    checks,
    auditEvents: security.audit.list().length,
    finalGrantCount: grants.length,
  };
}
