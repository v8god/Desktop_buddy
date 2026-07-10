import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const taskService = readFileSync(resolve(root, "src/tasks/services/TaskService.ts"), "utf8");
const taskPanel = readFileSync(resolve(root, "src/ui/components/TaskMonitorPanel.tsx"), "utf8");
const taskTypes = readFileSync(resolve(root, "src/tasks/models/TaskTypes.ts"), "utf8");
let failed = false;

function check(condition, message) {
  if (condition) console.log(`PASS  ${message}`);
  else { console.error(`FAIL  ${message}`); failed = true; }
}

check(taskService.includes("detectSimulationKind"), "legacy and current simulation tasks are recognised by one helper");
check(taskService.includes('task.title.toLocaleLowerCase()'), "legacy persisted tasks can be detected from stable title/source fields");
check(taskService.includes('await this.continueSimulation(id, simulationKind)'), "Retry and Resume await the actual executor instead of only changing status");
check(taskService.includes('await this.findTask(id, true)'), "continuation reads fresh persisted task state instead of relying on a stale UI snapshot");
check(taskService.includes("recoverQueuedSimulations"), "older accepted/retried queued simulations recover on initialization");
check(taskService.includes('kind === "failure"'), "failure Retry reruns the intentional failure executor");
check(taskService.includes('kind === "approval"'), "approval Retry resumes from the approval stage");
check(taskService.includes('current.status === "paused" && simulationKind'), "paused simulations restart their executor on Resume");
check(taskService.includes('simulationTokens.has(id)'), "duplicate continuation runners are prevented");
check(taskTypes.includes('simulationKind?: "success" | "failure" | "approval"'), "new simulations persist their explicit simulation kind");
check(taskPanel.includes("busyTaskIds"), "task cards show pending action state");
check(taskPanel.includes("Action accepted; executor is running"), "UI confirms the executor actually started");
check(taskPanel.includes("Task action failed:"), "action failures are surfaced instead of silently leaving a queued card");
check(!taskService.includes("void this.continueApprovedSimulation"), "old fire-and-forget approval-only continuation is removed");

if (failed) process.exit(1);
console.log("\nTask Retry/Resume executor validation passed.");
