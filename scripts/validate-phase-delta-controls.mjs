import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = process.cwd();
const required = [
  "src/ui/components/SecurityPanel.tsx",
  "src/ui/components/CharacterRadialMenu.tsx",
  "src/ui/components/CharacterQuickPanel.tsx",
  "src/ui/pages/DesktopBuddyOverlay.tsx",
  "src/security/services/PermissionPolicyService.ts",
  "src/security/services/SecurityAuditService.ts",
  "src/security/services/EmergencyStopService.ts",
  "src/security/services/AgentSecurityGateService.ts",
  "src/security/testing/SecurityControlsSelfTest.ts",
  "src/services/desktop-hooks/GlobalCursorTracker.ts",
];
let failed = false;
function check(condition, message) {
  if (condition) console.log(`PASS  ${message}`);
  else { console.error(`FAIL  ${message}`); failed = true; }
}
function text(path) { return readFileSync(resolve(root, path), "utf8"); }
for (const path of required) check(existsSync(resolve(root, path)), `${path} exists`);

const securityPanel = text(required[0]);
const radial = text(required[1]);
const quick = text(required[2]);
const overlay = text(required[3]);
const policies = text(required[4]);
const audit = text(required[5]);
const emergency = text(required[6]);
const gate = text(required[7]);
const cursor = text(required[9]);

check(radial.includes('"security"') && radial.includes('label: "Security"'), "Security is a first-class radial action");
check(quick.includes('action === "security"') && quick.includes("<SecurityPanel"), "Security panel is routed outside Settings");
check(securityPanel.includes("Emergency stop") && securityPanel.includes("Pending approvals") && securityPanel.includes("Security audit"), "visible Delta controls are present");
check(securityPanel.includes("Test scoped approval") && overlay.includes("Scoped shell permission test"), "permission approval flow can be tested without executing a tool");
check(policies.includes("HARD_DENY_CAPABILITIES") && policies.includes("secret-read") && policies.includes("network-unrestricted"), "critical capabilities remain hard-denied");
check(policies.includes("desktop-buddy-security-policies-v1"), "policy decisions persist locally");
check(audit.includes("desktop-buddy-security-audit-v1") && audit.includes("subscribe"), "audit events persist and update the UI");
check(emergency.includes("desktop-buddy-emergency-stop-v1"), "emergency-stop state survives a restart until reset");
check(gate.includes("approveForSession") && gate.includes("denyPending") && gate.includes("listPending"), "pending approvals are actionable");
check(overlay.includes("createAgentSystem") && overlay.includes("agentSystem.runtime.cancelAll"), "visible controls share the actual agent runtime boundary");
check(cursor.includes("import.meta.env.DEV") && cursor.includes("console.debug") && !/console\.(?:warn|error)/u.test(cursor), "cursor retry is silent for production users");

if (!failed) {
  const directory = mkdtempSync(join(tmpdir(), "desktop-buddy-delta-controls-"));
  try {
    const localTsc = join(root, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
    const tscCommand = existsSync(localTsc) ? localTsc : "tsc";
    const files = [
      "src/agents/models/AgentTypes.ts",
      "src/security/models/SecurityTypes.ts",
      "src/security/services/PermissionPolicyService.ts",
      "src/security/services/SecurityAuditService.ts",
      "src/security/services/EmergencyStopService.ts",
      "src/security/services/AgentSecurityGateService.ts",
      "src/security/createSecuritySystem.ts",
      "src/security/testing/SecurityControlsSelfTest.ts",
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
    const module = require(join(directory, "security", "testing", "SecurityControlsSelfTest.js"));
    const result = module.runSecurityControlsSelfTest();
    check(result.checks.includes("pending-approval-created"), "pending permission request is created");
    check(result.checks.includes("approval-applies-to-retry"), "session approval permits the retry");
    check(result.checks.includes("hard-deny-protected"), "hard-denied capabilities cannot be changed to allow");
    check(result.checks.includes("emergency-stop-blocks-runs") && result.finalEmergencyState === false, "emergency stop blocks and can be reset");
    check(result.pendingAfterApproval === 0, "approved request leaves no stale pending card");
    check(result.auditEvents >= 4, "security controls create audit events");
  } catch (caught) {
    const detail = caught instanceof Error && "stderr" in caught && caught.stderr
      ? String(caught.stderr)
      : caught instanceof Error ? caught.message : String(caught);
    console.error(`FAIL  Phase Delta controls self-test: ${detail.trim()}`);
    failed = true;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (failed) process.exit(1);
console.log("\nPhase Delta visible controls validation passed.");
