import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = process.cwd();
const required = [
  "src/agents/models/AgentTypes.ts",
  "src/agents/config/AgentConfigurationBoundary.ts",
  "src/agents/runtime/AgentRegistry.ts",
  "src/agents/runtime/AgentConnectorRuntime.ts",
  "src/agents/runtime/AgentTaskBridge.ts",
  "src/agents/connectors/FunctionAgentConnector.ts",
  "src/agents/connectors/EchoAgentConnector.ts",
  "src/agents/createAgentSystem.ts",
  "src/agents/testing/AgentConnectorSelfTest.ts",
  "src/agents/index.ts",
  "docs/PHASE_ALPHA_AGENT_CONNECTOR_FOUNDATION.md",
];

let failed = false;
function check(condition, message) {
  if (condition) console.log(`PASS  ${message}`);
  else { console.error(`FAIL  ${message}`); failed = true; }
}
function text(path) { return readFileSync(resolve(root, path), "utf8"); }

for (const path of required) check(existsSync(resolve(root, path)), `${path} exists`);

const types = text("src/agents/models/AgentTypes.ts");
const config = text("src/agents/config/AgentConfigurationBoundary.ts");
const registry = text("src/agents/runtime/AgentRegistry.ts");
const runtime = text("src/agents/runtime/AgentConnectorRuntime.ts");
const bridge = text("src/agents/runtime/AgentTaskBridge.ts");
const functionConnector = text("src/agents/connectors/FunctionAgentConnector.ts");
const selfTest = text("src/agents/testing/AgentConnectorSelfTest.ts");
const propLayer = text("src/characters/live2d/Live2DPropLayer.ts");
const overlay = text("src/ui/pages/DesktopBuddyOverlay.tsx");

check(types.includes("interface AgentConnector"), "provider-neutral connector interface exists");
check(types.includes("AgentCapabilityDescriptor") && types.includes("requestedCapabilities"), "capability contracts exist");
check(types.includes('type: "progress"') && types.includes('type: "waiting-for-user"') && types.includes('type: "completed"'), "normalized streaming task events exist");
check(types.includes("AgentHealthReport") && types.includes("AgentIsolationLevel"), "health and isolation contracts exist");
check(config.includes("AgentConfigurationBoundary") && config.includes("AgentSecretAccessor"), "configuration/auth boundary exists");
check(config.includes("requested undeclared secret field"), "agents cannot request undeclared secrets");
check(registry.includes("findByCapabilities") && registry.includes("already registered"), "registry supports capability lookup and duplicate protection");
check(runtime.includes("maximumConcurrency") && runtime.includes("clampTimeout"), "runtime enforces concurrency and timeout isolation");
check(runtime.includes("normalizeEvent") && runtime.includes('type: "accepted"'), "runtime normalizes stream ordering");
check(runtime.includes("checkHealth") && runtime.includes("misconfigured"), "runtime health checks report configuration failures");
check(bridge.includes("Agents never write SQLite directly") && bridge.includes("executeAsTask"), "agent events bridge through TaskService");
check(functionConnector.includes("FunctionAgentConnector"), "future in-process agents can register through a function adapter");
check(selfTest.includes("scoped-secret-boundary") && selfTest.includes("cancellation-and-concurrency"), "self-test covers auth, cancellation, and concurrency");

const agentFiles = collect(resolve(root, "src/agents")).filter(path => /\.tsx?$/u.test(path));
const combinedAgents = agentFiles.map(path => readFileSync(path, "utf8")).join("\n");
check(!/(?:from\s+["'][^"']*(?:characters|animation|ui)\/|@tauri-apps)/u.test(combinedAgents), "agent foundation has no Live2D, UI, animation, or Tauri coupling");
check(!/sk-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}/u.test(combinedAgents), "no obvious credential is embedded");

check(propLayer.includes("const VOICE_INDICATOR_GAP = 5;"), "voice indicator gap is five pixels");
check(propLayer.includes("clamp(bounds.width / 460, 0.78, 1.08)"), "original voice-indicator scale/look is restored");
check(propLayer.includes("bounds.y - height - VOICE_INDICATOR_GAP"), "voice indicator remains above the model");
check(!propLayer.includes("bounds.y + bounds.height * 0.13"), "old face-covering placement is absent");
check(overlay.includes("topHeadroom: 42"), "headroom is reduced to the compact value");

if (!failed) {
  const directory = mkdtempSync(join(tmpdir(), "desktop-buddy-alpha-"));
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
      "src/agents/connectors/EchoAgentConnector.ts",
      "src/security/models/SecurityTypes.ts",
      "src/security/services/PermissionPolicyService.ts",
      "src/security/services/SecurityAuditService.ts",
      "src/security/services/EmergencyStopService.ts",
      "src/security/services/AgentSecurityGateService.ts",
      "src/security/createSecuritySystem.ts",
      "src/agents/createAgentSystem.ts",
      "src/agents/testing/AgentConnectorSelfTest.ts",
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
    ], {
      cwd: root,
      stdio: "pipe",
      shell: process.platform === "win32",
    });
    const require = createRequire(import.meta.url);
    const module = require(join(directory, "agents", "testing", "AgentConnectorSelfTest.js"));
    const result = await module.runAgentConnectorSelfTest();
    check(result.summary === "Phase Alpha: connector ready", "runtime self-test returned normalized output");
    check(result.events.join(",") === "accepted,started,progress,message,completed", "runtime self-test emitted the expected event order");
    check(result.checks.length >= 7, "runtime self-test completed all isolation checks");
  } catch (caught) {
    const detail = caught instanceof Error && "stderr" in caught && caught.stderr
      ? String(caught.stderr)
      : caught instanceof Error ? caught.message : String(caught);
    console.error(`FAIL  Phase Alpha runtime self-test: ${detail.trim()}`);
    failed = true;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (failed) process.exit(1);
console.log("\nPhase Alpha agent connector foundation validation passed.");

function collect(path) {
  if (!existsSync(path)) return [];
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).flatMap(name => collect(join(path, name)));
}
