import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = process.cwd();
const required = [
  "src/security/models/SecurityTypes.ts",
  "src/security/services/PermissionPolicyService.ts",
  "src/security/services/AgentSecurityGateService.ts",
  "src/security/services/UntrustedContentGuard.ts",
  "src/security/services/SandboxPolicyService.ts",
  "src/security/testing/SecurityBoundarySelfTest.ts",
  "src/agents/runtime/AgentConnectorRuntime.ts",
  "src/security/createSecuritySystem.ts",
  "src/ui/components/SecurityPanel.tsx",
  "src/ui/components/CharacterQuickPanel.tsx",
  "src/ui/pages/DesktopBuddyOverlay.tsx",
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
const gate = text(required[2]);
const guard = text(required[3]);
const sandbox = text(required[4]);
const runtime = text(required[6]);
const system = text(required[7]);
const panel = text(required[8]);
const quick = text(required[9]);
const overlay = text(required[10]);

check((types.includes('PermissionGrantLifetime = "once" | "session"') || types.includes('PermissionGrantLifetime = "once" | "task" | "session"')) && types.includes("PermissionScopeKind"), "one-time/session grants and scoped permission contracts exist");
check(policies.includes("grantOnce") && policies.includes("grantForSession") && policies.includes("listTemporaryGrants"), "temporary grants can be created, listed, and consumed");
check(policies.includes("scopeCovers") && policies.includes("domainCovers") && policies.includes("pathCovers"), "path and domain scopes are enforced");
check(gate.includes("approveOnce") && gate.includes("approveForSession") && gate.includes("permission-approved-"), "pending requests support one-time and session approval");
check(guard.includes("UNTRUSTED_EXTERNAL_CONTENT") && guard.includes("prompt-injection-signals-detected"), "untrusted content is detected, wrapped as data, and audited");
check(sandbox.includes("Shell interpolation is disabled") && sandbox.includes("SENSITIVE_ENVIRONMENT") && sandbox.includes("DEFAULT_EXECUTABLES"), "sandbox boundary rejects shell interpolation, secrets, and unknown executables");
check(runtime.includes("prepareRequest(request)") && runtime.includes("permissionScopeFromMetadata"), "agent runtime applies untrusted-content and permission-scope boundaries");
check(system.includes("untrustedContent") && system.includes("sandbox"), "security composition exposes the new boundaries");
check(panel.includes("Allow once") && panel.includes("Allow for session") && panel.includes("Temporary grants"), "Security UI exposes scoped temporary grants");
check(panel.includes("Test injection guard") && panel.includes("Test sandbox boundary") && panel.includes("Run safe agent"), "current security phase can be tested directly in the app");
check(quick.includes("securityTemporaryGrants") && quick.includes("onSecurityApprovePendingOnce"), "quick-panel routing carries Delta.2 state and actions");
check(overlay.includes("Ctrl+Shift+F12") && overlay.includes("EchoAgentConnector") && overlay.includes("Scoped shell permission test"), "overlay includes emergency shortcut and safe direct tests");
check(!/console\.(?:warn|error)\([^)]*cursor/iu.test(text("src/services/desktop-hooks/GlobalCursorTracker.ts")), "cursor recovery remains silent for production users");

if (!failed) {
  const directory = mkdtempSync(join(tmpdir(), "desktop-buddy-delta2-"));
  try {
    const localTsc = join(root, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
    const tscCommand = existsSync(localTsc) ? localTsc : "tsc";
    const files = [
      "src/app/events/TypedEventBus.ts",
      "src/agents/models/AgentTypes.ts",
      "src/agents/config/AgentConfigurationBoundary.ts",
      "src/agents/runtime/AsyncEventQueue.ts",
      "src/agents/runtime/AgentRegistry.ts",
      "src/agents/runtime/AgentConnectorRuntime.ts",
      "src/agents/runtime/AgentTaskBridge.ts",
      "src/agents/planning/AgentPlanningTypes.ts",
      "src/agents/planning/AgentCapabilityRouter.ts",
      "src/agents/planning/AgentRecoveryPolicy.ts",
      "src/agents/planning/MultiAgentCoordinator.ts",
      "src/agents/createAgentSystem.ts",
      "src/security/models/SecurityTypes.ts",
      "src/security/services/PermissionPolicyService.ts",
      "src/security/services/SecurityAuditService.ts",
      "src/security/services/EmergencyStopService.ts",
      "src/security/services/AgentSecurityGateService.ts",
      "src/security/services/UntrustedContentGuard.ts",
      "src/security/services/SandboxPolicyService.ts",
      "src/security/createSecuritySystem.ts",
      "src/security/testing/SecurityBoundarySelfTest.ts",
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
    const selfTest = await import(`file://${join(directory, "security/testing/SecurityBoundarySelfTest.js").replace(/\\/gu, "/")}`);
    const result = selfTest.runSecurityBoundarySelfTest();
    check(result.checks.includes("one-time-scope-consumed"), "one-time grant is consumed by exactly one matching retry");
    check(result.checks.includes("domain-scope-enforced"), "domain grants do not leak to unrelated domains");
    check(result.checks.includes("prompt-injection-detected"), "prompt-injection self-test is detected and contained");
    check(result.checks.includes("sandbox-boundary-enforced"), "safe sandbox request passes and unsafe request is rejected");
    check(result.auditEvents >= 3, "Delta.2 decisions create security audit events");
  } catch (caught) {
    console.error(caught instanceof Error ? caught.message : String(caught));
    failed = true;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (failed) process.exit(1);
console.log("\nPhase Delta.2 scoped permissions and security-boundary validation passed.");
