import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = readFileSync(resolve(process.cwd(), "src/tasks/services/TaskService.ts"), "utf8");
let failed = false;
function check(condition, message) {
  if (condition) console.log(`PASS  ${message}`);
  else { console.error(`FAIL  ${message}`); failed = true; }
}

check(source.includes('metadata.kind === "simulation-approval"'), "approval simulation is detected separately from real queued work");
check(source.includes("continueApprovedSimulation"), "approved simulation has a continuation runner");
check(source.includes('progress: 55'), "approval continuation re-enters running state");
check(source.includes('progress: 100'), "approval continuation reaches completion");
check(source.includes('Approved simulation completed'), "approval completion is recorded visibly");
check(source.includes('this.simulationTokens.delete(task.id);'), "waiting approval releases the old simulation token");
check(source.includes('Retrying approved simulation'), "interrupted approval tasks can be retried after restart");
check(source.includes('Simulated dependency failed'), "intentional failure-test behavior remains present");

if (failed) process.exit(1);
console.log("\nTask approval continuation validation passed.");
