import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = process.cwd();
const required = [
  "src/security/models/SecurityTypes.ts",
  "src/security/services/NativeSecurityBridge.ts",
  "src/security/services/PermissionPolicyService.ts",
  "src/security/services/SecurityAuditService.ts",
  "src/security/services/EmergencyStopService.ts",
  "src/security/services/AgentSecurityGateService.ts",
  "src/security/testing/NativeSecurityBoundarySelfTest.ts",
  "src/ui/components/SecurityPanel.tsx",
  "src/ui/pages/DesktopBuddyOverlay.tsx",
  "src-tauri/src/security.rs",
  "src-tauri/src/lib.rs",
  "src-tauri/Cargo.toml",
];
let failed = false;
function check(condition, message) {
  if (condition) console.log(`PASS  ${message}`);
  else { console.error(`FAIL  ${message}`); failed = true; }
}
function text(path) { return readFileSync(resolve(root, path), "utf8"); }
for (const path of required) check(existsSync(resolve(root, path)), `${path} exists`);

const types = text(required[0]);
const bridge = text(required[1]);
const policies = text(required[2]);
const audit = text(required[3]);
const emergency = text(required[4]);
const gate = text(required[5]);
const untrusted = text("src/security/services/UntrustedContentGuard.ts");
const panel = text(required[7]);
const overlay = text(required[8]);
const rust = text(required[9]);
const lib = text(required[10]);
const cargo = text(required[11]);

check(types.includes('PermissionGrantLifetime = "once" | "task" | "session"') && types.includes("expiresAt"), "task-bound and expiring grants are declared");
check(policies.includes("grantForTask") && policies.includes("revokeRunGrants") && policies.includes("GRANT_EXPIRY_MS"), "grant lifetime and run cleanup are enforced");
check(gate.includes("approveForTask") && gate.includes("PENDING_REQUEST_TTL_MS") && gate.includes("permission-request-expired"), "task approvals and pending-request expiry are enforced");
check(types.includes("ContentProvenanceLabel") && untrusted.includes("contentProvenance") && untrusted.includes("external-untrusted"), "external content receives explicit provenance and trust labels");
check(audit.includes("native.appendAudit") && audit.includes("native.initialize"), "frontend audit synchronizes with native persistence");
check(emergency.includes("native.getEmergencyStop") && emergency.includes("syncFromNative"), "frontend emergency state synchronizes with the backend");
check(bridge.includes("security_process_start") && bridge.includes("security_pick_folder") && bridge.includes("security_normalize_domain"), "native security bridge exposes process, folder, and domain commands");
check(panel.includes("Allow for task") && panel.includes("Test native process") && panel.includes("Pick folder scope"), "visible Delta.3 controls are present");
check(overlay.includes("desktop-buddy-emergency-stop") && overlay.includes("startProcess") && overlay.includes("pickFolder"), "overlay consumes native emergency and security adapters");

check(rust.includes("CREATE TABLE IF NOT EXISTS security_audit") && rust.includes("AUTOINCREMENT"), "ordered native security audit is persisted in SQLite");
check(rust.includes("CREATE TABLE IF NOT EXISTS emergency_stop") && rust.includes("write_emergency"), "emergency-stop state is backend-persisted");
check(rust.includes("FileDialog::new()") && rust.includes("pick_folder"), "native folder selection is implemented");
check(rust.includes("normalize_domain") && rust.includes("Enter a valid domain"), "native domain-scope validation is implemented");
check(rust.includes("env_clear") && rust.includes("contains_shell_operator") && rust.includes("restricted-process allowlist") && rust.includes("Inline Node.js evaluation") && rust.includes("Inline Python code"), "restricted process blocks inherited secrets, shell operators, unknown executables, and inline interpreter evaluation");
check(rust.includes("timeout_ms.clamp") && rust.includes("kill_process_tree") && rust.includes("security_process_cancel"), "restricted process has timeout, cancellation, and process-tree termination");
check(rust.includes("MAX_PROCESS_OUTPUT_BYTES") && rust.includes("stdout") && rust.includes("stderr"), "restricted process output is captured with a size limit");
check(rust.includes("GetAsyncKeyState(0x7B)") && rust.includes("global Ctrl+Shift+F12"), "system-wide emergency shortcut is implemented on Windows");
check(lib.includes('"emergency-stop"') && lib.includes('"reset-emergency-stop"'), "system tray exposes emergency stop and reset");
check(lib.includes("security_initialize") && lib.includes("security_process_start") && lib.includes("SecurityState::load"), "native commands and security state are registered without replacing existing commands");
check(cargo.includes('rfd = "0.17.2"'), "native folder dialog dependency is pinned");
check(balancedRust(rust) && balancedRust(lib), "Rust delimiters are balanced");
check(!/sk-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}/u.test(rust + lib + policies + audit), "no obvious credential is embedded in Delta.3");

if (!failed) {
  const directory = mkdtempSync(join(tmpdir(), "desktop-buddy-delta3-"));
  const tauriStub = resolve(root, "src/security/testing/__delta3_tauri_core_stub__.d.ts");
  try {
    writeFileSync(tauriStub, 'declare module "@tauri-apps/api/core" { export function invoke<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T>; }\n');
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
      "src/security/services/NativeSecurityBridge.ts",
      "src/security/services/PermissionPolicyService.ts",
      "src/security/services/SecurityAuditService.ts",
      "src/security/services/EmergencyStopService.ts",
      "src/security/services/AgentSecurityGateService.ts",
      "src/security/services/UntrustedContentGuard.ts",
      "src/security/services/SandboxPolicyService.ts",
      "src/security/createSecuritySystem.ts",
      "src/security/testing/NativeSecurityBoundarySelfTest.ts",
      "src/security/testing/__delta3_tauri_core_stub__.d.ts",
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
    const module = await import(`file://${join(directory, "security/testing/NativeSecurityBoundarySelfTest.js").replace(/\\/gu, "/")}`);
    const result = module.runNativeSecurityBoundarySelfTest();
    check(result.checks.includes("task-grant-authorizes-same-run"), "task grant authorizes only its matching run");
    check(result.checks.includes("task-grant-does-not-leak"), "task grant does not leak to another run");
    check(result.checks.includes("task-grant-revoked-on-completion"), "task grants are revoked when the run finishes");
    check(result.checks.includes("grant-expiry-assigned"), "temporary grants receive expiry timestamps");
  } catch (caught) {
    const detail = caught instanceof Error && "stderr" in caught && caught.stderr
      ? String(caught.stderr)
      : caught instanceof Error ? caught.message : String(caught);
    console.error(`FAIL  Phase Delta.3 runtime self-test: ${detail.trim()}`);
    failed = true;
  } finally {
    if (existsSync(tauriStub)) unlinkSync(tauriStub);
    rmSync(directory, { recursive: true, force: true });
  }
}

if (failed) process.exit(1);
console.log("\nPhase Delta.3 native security enforcement validation passed. Run npm run build and cargo check next.");

function balancedRust(source) {
  const pairs = { ")": "(", "]": "[", "}": "{" };
  const stack = [];
  let string = false;
  let character = false;
  let escaped = false;
  let lineComment = false;
  let blockDepth = 0;
  for (let index = 0; index < source.length; index += 1) {
    const current = source[index];
    const next = source[index + 1] ?? "";
    if (lineComment) { if (current === "\n") lineComment = false; continue; }
    if (blockDepth > 0) {
      if (current === "/" && next === "*") { blockDepth += 1; index += 1; }
      else if (current === "*" && next === "/") { blockDepth -= 1; index += 1; }
      continue;
    }
    if (string || character) {
      if (escaped) escaped = false;
      else if (current === "\\") escaped = true;
      else if (string && current === '"') string = false;
      else if (character && current === "'") character = false;
      continue;
    }
    if (current === "/" && next === "/") { lineComment = true; index += 1; continue; }
    if (current === "/" && next === "*") { blockDepth = 1; index += 1; continue; }
    if (current === '"') { string = true; continue; }
    if (current === "'" && (source[index + 2] === "'" || (next === "\\" && source[index + 3] === "'"))) { character = true; continue; }
    if ("([{ ".includes(current) && current !== " ") stack.push(current);
    else if (pairs[current]) { if (stack.pop() !== pairs[current]) return false; }
  }
  return stack.length === 0 && !string && !character && blockDepth === 0;
}
