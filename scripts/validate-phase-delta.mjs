import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = process.cwd();
const required = [
  "src/security/models/SecurityTypes.ts",
  "src/security/services/PermissionPolicyService.ts",
  "src/security/services/SecurityAuditService.ts",
  "src/security/services/EmergencyStopService.ts",
  "src/security/services/AgentSecurityGateService.ts",
  "src/security/createSecuritySystem.ts",
  "src/security/testing/SecurityFoundationSelfTest.ts",
  "src/agents/runtime/AgentConnectorRuntime.ts",
  "src/agents/createAgentSystem.ts",
  "docs/PHASE_DELTA_SECURITY_FOUNDATION.md",
];
let failed = false;
function check(condition, message) {
  if (condition) console.log(`PASS  ${message}`);
  else { console.error(`FAIL  ${message}`); failed = true; }
}
function text(path) { return readFileSync(resolve(root, path), "utf8"); }
for (const path of required) check(existsSync(resolve(root, path)), `${path} exists`);

const types = text(required[0]);
const policies = text(required[1]);
const gate = text(required[4]);
const runtime = text(required[7]);
const system = text(required[8]);
check(types.includes("PermissionDecision") && types.includes("SecurityAuditEvent"), "permission and audit contracts exist");
check(policies.includes("shell-execute") && policies.includes("secret-read"), "high-risk capabilities have explicit policies");
check(policies.includes("grantForSession") && policies.includes("revokeSessionGrants"), "session approval grants are scoped and revocable");
check(gate.includes("AgentPermissionRequiredError") && gate.includes("emergencyStop"), "approval and emergency-stop boundaries exist");
check(runtime.includes("this.security.authorize") && runtime.includes("cancelAll"), "agent runtime enforces permission checks and emergency cancellation");
check(system.includes("createSecuritySystem") && system.includes("readonly security"), "security system is exposed through the AgentSystem composition root");
check(!/sk-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}/u.test(required.map(text).join("\n")), "no obvious credential is embedded in the security foundation");

if (!failed) {
  const directory = mkdtempSync(join(tmpdir(), "desktop-buddy-delta-"));
  try {
    const localTsc = join(root, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
    const tscCommand = existsSync(localTsc) ? localTsc : "tsc";
    const files = [
      "src/app/events/TypedEventBus.ts",
      "src/tasks/models/TaskTypes.ts",
      "src/agents/models/AgentTypes.ts",
      "src/agents/config/AgentConfigurationBoundary.ts",
      "src/agents/runtime/AgentRegistry.ts",
      "src/agents/runtime/AsyncEventQueue.ts",
      "src/agents/runtime/AgentConnectorRuntime.ts",
      "src/agents/runtime/AgentTaskBridge.ts",
      "src/agents/connectors/FunctionAgentConnector.ts",
      "src/agents/planning/AgentPlanningTypes.ts",
      "src/agents/planning/AgentCapabilityRouter.ts",
      "src/agents/planning/AgentRecoveryPolicy.ts",
      "src/agents/planning/MultiAgentCoordinator.ts",
      "src/security/models/SecurityTypes.ts",
      "src/security/services/PermissionPolicyService.ts",
      "src/security/services/SecurityAuditService.ts",
      "src/security/services/EmergencyStopService.ts",
      "src/security/services/AgentSecurityGateService.ts",
      "src/security/createSecuritySystem.ts",
      "src/agents/createAgentSystem.ts",
      "src/security/testing/SecurityFoundationSelfTest.ts",
    ];
    execFileSync(tscCommand, [
      "--outDir", directory,
      "--rootDir", "src",
      "--target", "ES2020",
      "--lib", "ES2020,DOM",
      "--module", "commonjs",
      "--moduleResolution", "node",
      "--strict",
      "--skipLibCheck",
      ...files,
    ], { cwd: root, stdio: "pipe", shell: process.platform === "win32" });
    const require = createRequire(import.meta.url);
    const module = require(join(directory, "security", "testing", "SecurityFoundationSelfTest.js"));
    const result = await module.runSecurityFoundationSelfTest();
    check(result.finalStatus === "Phase Delta security foundation ready", "security self-test completed");
    check(result.checks.includes("high-risk-approval-required") && result.checks.includes("secret-read-denied"), "approval and deny policies passed");
    check(result.checks.includes("emergency-stop-cancelled-runs") && result.checks.includes("emergency-stop-blocked-new-runs"), "emergency stop cancels and blocks runs");
    check(result.auditEvents >= 6, "security audit captured permission and run events");
  } catch (caught) {
    const detail = caught instanceof Error && "stderr" in caught && caught.stderr
      ? String(caught.stderr)
      : caught instanceof Error ? caught.message : String(caught);
    console.error(`FAIL  Phase Delta runtime self-test: ${detail.trim()}`);
    failed = true;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (failed) process.exit(1);
console.log("\nPhase Delta permission and emergency-stop foundation validation passed.");
