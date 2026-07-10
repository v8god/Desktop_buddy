import { createSecuritySystem } from "../createSecuritySystem";

export interface SecurityControlsSelfTestResult {
  readonly checks: readonly string[];
  readonly auditEvents: number;
  readonly pendingAfterApproval: number;
  readonly finalEmergencyState: boolean;
}

export function runSecurityControlsSelfTest(): SecurityControlsSelfTestResult {
  const security = createSecuritySystem();
  const checks: string[] = [];
  const request = {
    requestId: "delta-ui-permission-test",
    agentId: "delta-ui-test-agent",
    runId: "delta-ui-test-run",
    capabilities: ["shell-execute"],
    executionMode: "in-process" as const,
    isolation: "restricted-process" as const,
    taskLabel: "Delta UI permission test",
    scope: { kind: "command", values: ["node --version"], access: "execute" } as const,
  };

  const initial = security.gate.authorize(request);
  if (initial.decision !== "ask" || security.gate.listPending().length !== 1) {
    throw new Error("High-risk permission was not added to the pending approval queue.");
  }
  checks.push("pending-approval-created");

  if (!security.gate.approveForSession(request.requestId)) {
    throw new Error("Pending permission could not be approved.");
  }
  const afterApproval = security.gate.authorize({ ...request, requestId: "delta-ui-permission-retry" });
  if (afterApproval.decision !== "allow") throw new Error("Session grant was not applied to retry.");
  checks.push("approval-applies-to-retry");

  security.policies.setDecision("secret-read", "allow");
  const hardDenied = security.policies.evaluate({
    ...request,
    requestId: "delta-ui-secret-test",
    runId: "delta-ui-secret-run",
    capabilities: ["secret-read"],
  });
  if (hardDenied.decision !== "deny") throw new Error("Hard-denied secret access became allowed.");
  checks.push("hard-deny-protected");

  security.emergencyStop.engage("Delta UI self-test emergency stop.");
  const blocked = security.gate.authorize({
    ...request,
    requestId: "delta-ui-emergency-test",
    runId: "delta-ui-emergency-run",
    capabilities: ["analysis"],
  });
  if (blocked.decision !== "deny") throw new Error("Emergency stop did not block a new run.");
  checks.push("emergency-stop-blocks-runs");

  security.emergencyStop.reset();
  if (security.emergencyStop.getState().engaged) throw new Error("Emergency stop did not reset.");
  checks.push("emergency-stop-reset");

  return {
    checks,
    auditEvents: security.audit.list().length,
    pendingAfterApproval: security.gate.listPending().length,
    finalEmergencyState: security.emergencyStop.getState().engaged,
  };
}
