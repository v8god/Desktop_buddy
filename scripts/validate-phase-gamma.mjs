import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = process.cwd();
const required = [
  "src/agents/planning/AgentPlanningTypes.ts",
  "src/agents/planning/AgentCapabilityRouter.ts",
  "src/agents/planning/AgentRecoveryPolicy.ts",
  "src/agents/planning/DeterministicTaskDecomposer.ts",
  "src/agents/planning/MultiAgentCoordinator.ts",
  "src/agents/testing/MultiAgentCoordinatorSelfTest.ts",
  "docs/PHASE_GAMMA_MULTI_AGENT_RUNTIME.md",
];
let failed = false;
function check(condition, message) {
  if (condition) console.log(`PASS  ${message}`);
  else { console.error(`FAIL  ${message}`); failed = true; }
}
function text(path) { return readFileSync(resolve(root, path), "utf8"); }
for (const path of required) check(existsSync(resolve(root, path)), `${path} exists`);

const types = text(required[0]);
const router = text(required[1]);
const recovery = text(required[2]);
const decomposer = text(required[3]);
const coordinator = text(required[4]);
const selfTest = text(required[5]);
const system = text("src/agents/createAgentSystem.ts");

check(types.includes("AgentExecutionPlan") && types.includes("dependsOn"), "dependency-aware plan contract exists");
check(router.includes("find") || router.includes("runtime.registry.list"), "capability router evaluates registered connectors");
check(router.includes("health") && router.includes("activeCount"), "routing uses health and current load");
check(recovery.includes("retry-same-agent") && recovery.includes("try-next-agent"), "retry and fallback recovery decisions exist");
check(decomposer.includes("detectCycle") && decomposer.includes("unknown step"), "plans reject cycles and invalid dependencies");
check(coordinator.includes("maximumParallelism") && coordinator.includes("dependenciesCompleted"), "coordinator executes bounded dependency waves");
check(coordinator.includes("dependencyResults") && coordinator.includes("AgentTaskBridge"), "dependency outputs and persistent subtasks are bridged");
check(coordinator.includes("signal.aborted") && coordinator.includes("cancel"), "plan cancellation is propagated");
check(system.includes("readonly coordinator") && system.includes("new MultiAgentCoordinator"), "Phase Gamma is exposed by the AgentSystem composition root");
check(selfTest.includes("dependency-order") && selfTest.includes("cycle-rejection"), "self-test covers routing order and graph safety");

if (!failed) {
  const directory = mkdtempSync(join(tmpdir(), "desktop-buddy-gamma-"));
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
      "src/agents/planning/DeterministicTaskDecomposer.ts",
      "src/agents/planning/MultiAgentCoordinator.ts",
      "src/security/models/SecurityTypes.ts",
      "src/security/services/PermissionPolicyService.ts",
      "src/security/services/SecurityAuditService.ts",
      "src/security/services/EmergencyStopService.ts",
      "src/security/services/AgentSecurityGateService.ts",
      "src/security/createSecuritySystem.ts",
      "src/agents/createAgentSystem.ts",
      "src/agents/testing/MultiAgentCoordinatorSelfTest.ts",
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
    const module = require(join(directory, "agents", "testing", "MultiAgentCoordinatorSelfTest.js"));
    const result = await module.runMultiAgentCoordinatorSelfTest();
    check(result.status === "completed", "multi-agent self-test plan completed");
    check(result.steps.join(",") === "research,write", "dependency order was respected");
    check(result.checks.includes("capability-routing") && result.checks.includes("cycle-rejection"), "routing and graph safety checks passed");
  } catch (caught) {
    const detail = caught instanceof Error && "stderr" in caught && caught.stderr
      ? String(caught.stderr)
      : caught instanceof Error ? caught.message : String(caught);
    console.error(`FAIL  Phase Gamma runtime self-test: ${detail.trim()}`);
    failed = true;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (failed) process.exit(1);
console.log("\nPhase Gamma planning and multi-agent runtime validation passed.");
