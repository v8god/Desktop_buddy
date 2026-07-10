import { InMemoryAgentSecretStore } from "../../agents/config/AgentConfigurationBoundary";
import { FunctionAgentConnector } from "../../agents/connectors/FunctionAgentConnector";
import { createAgentSystem } from "../../agents/createAgentSystem";
import type { AgentManifest, AgentStreamEvent } from "../../agents/models/AgentTypes";
import { AgentPermissionRequiredError } from "../services/AgentSecurityGateService";

export interface SecurityFoundationSelfTestResult {
  readonly checks: readonly string[];
  readonly auditEvents: number;
  readonly finalStatus: string;
}

export async function runSecurityFoundationSelfTest(): Promise<SecurityFoundationSelfTestResult> {
  const secretStore = new InMemoryAgentSecretStore();
  const system = createAgentSystem(secretStore);
  const checks: string[] = [];

  const safeManifest = manifest("security-safe", ["analysis"]);
  system.register(new FunctionAgentConnector(safeManifest, async function* (_request, context) {
    yield { type: "started", runId: context.runId, at: Date.now() };
    yield { type: "completed", runId: context.runId, at: Date.now(), summary: "safe completed" };
  }));
  const safe = system.runtime.start("security-safe", { input: "test", requestedCapabilities: ["analysis"] });
  for await (const _event of safe.events) { /* drain */ }
  const safeResult = await safe.result;
  if (safeResult.status !== "completed") throw new Error("Safe capability did not complete.");
  checks.push("safe-capability-allowed");

  const shellManifest = manifest("security-shell", ["shell-execute"]);
  system.register(new FunctionAgentConnector(shellManifest, async function* (_request, context) {
    yield { type: "completed", runId: context.runId, at: Date.now(), summary: "shell placeholder" };
  }));
  let approvalRequired = false;
  try {
    system.runtime.start("security-shell", {
      input: "test",
      requestedCapabilities: ["shell-execute"],
      metadata: { permissionScope: { kind: "command", values: ["node --version"], access: "execute" } },
    });
  } catch (caught) {
    approvalRequired = caught instanceof AgentPermissionRequiredError;
  }
  if (!approvalRequired) throw new Error("High-risk capability did not require approval.");
  checks.push("high-risk-approval-required");

  system.security.policies.grantForSession("security-shell", ["shell-execute"], { kind: "command", values: ["node --version"], access: "execute" });
  const granted = system.runtime.start("security-shell", { input: "test", requestedCapabilities: ["shell-execute"], metadata: { permissionScope: { kind: "command", values: ["node --version"], access: "execute" } } });
  for await (const _event of granted.events) { /* drain */ }
  if ((await granted.result).status !== "completed") throw new Error("Session grant was not applied.");
  checks.push("session-grant-applied");

  const denied = system.security.policies.evaluate({
    requestId: "secret-test",
    runId: "secret-test",
    agentId: "security-shell",
    capabilities: ["secret-read"],
    executionMode: "in-process",
    isolation: "trusted-in-process",
  });
  if (denied.decision !== "deny") throw new Error("Unrestricted secret access was not denied.");
  checks.push("secret-read-denied");

  const longManifest = manifest("security-long", ["analysis"]);
  system.register(new FunctionAgentConnector(longManifest, async function* (_request, context) {
    yield { type: "started", runId: context.runId, at: Date.now() };
    await waitForAbort(context.signal);
    yield cancelled(context.runId, context.signal.reason);
  }));
  const longRun = system.runtime.start("security-long", { input: "wait", requestedCapabilities: ["analysis"] });
  const drain = (async () => { for await (const _event of longRun.events) { /* drain */ } })();
  system.security.emergencyStop.engage("Self-test emergency stop.");
  await drain;
  const cancelledResult = await longRun.result;
  if (cancelledResult.status !== "cancelled") throw new Error("Emergency stop did not cancel the active run.");
  checks.push("emergency-stop-cancelled-runs");

  let blocked = false;
  try {
    system.runtime.start("security-safe", { input: "blocked", requestedCapabilities: ["analysis"] });
  } catch {
    blocked = true;
  }
  if (!blocked) throw new Error("Emergency stop did not block new runs.");
  checks.push("emergency-stop-blocked-new-runs");

  system.security.emergencyStop.reset();
  const afterReset = system.runtime.start("security-safe", { input: "again", requestedCapabilities: ["analysis"] });
  for await (const _event of afterReset.events) { /* drain */ }
  if ((await afterReset.result).status !== "completed") throw new Error("Reset did not restore safe execution.");
  checks.push("emergency-stop-reset");

  return {
    checks,
    auditEvents: system.security.audit.list().length,
    finalStatus: "Phase Delta security foundation ready",
  };
}

function manifest(id: string, capabilities: readonly string[]): AgentManifest {
  return {
    id,
    label: id,
    version: "1.0.0",
    description: "Security foundation self-test connector",
    capabilities: capabilities.map(capability => ({ id: capability, label: capability, description: capability })),
    executionMode: "in-process",
    isolation: "trusted-in-process",
    maximumConcurrency: 1,
    defaultTimeoutMs: 10_000,
  };
}

function waitForAbort(signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
}

function cancelled(runId: string, reason: unknown): AgentStreamEvent {
  return { type: "cancelled", runId, at: Date.now(), reason: typeof reason === "string" ? reason : "cancelled" };
}
