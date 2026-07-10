import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = process.cwd();
const required = [
  "src/tasks/models/TaskTypes.ts",
  "src/tasks/services/TaskService.ts",
  "src/tasks/storage/TaskStore.ts",
  "src/ai/agents/RoutedProviderVoiceAgent.ts",
];
let failed = false;
function check(condition, message) {
  if (condition) console.log(`PASS  ${message}`);
  else { console.error(`FAIL  ${message}`); failed = true; }
}
function text(path) { return readFileSync(resolve(root, path), "utf8"); }
for (const path of required) check(existsSync(resolve(root, path)), `${path} exists`);

const taskService = text(required[1]);
const routed = text(required[3]);
const types = text(required[0]);
check(types.includes("TaskExecutor") && types.includes("replayPayloadJson"), "persistent replay metadata and executor contract exist");
check(taskService.includes("registerExecutor") && taskService.includes("continueRegisteredExecutor"), "TaskService owns real retry executors");
check(taskService.includes("PROVIDER_CONVERSATION_EXECUTOR_KIND"), "provider conversation retry kind is normalized");
check(taskService.includes("This task has no replay executor"), "non-replayable tasks are not misleadingly left queued");
check(taskService.includes("recoverQueuedExecutors"), "queued replayable tasks recover after restart");
check(routed.includes("registerExecutor(") && routed.includes("replayProviderTask"), "routed provider registers its retry executor");
check(routed.includes("startProviderRequest(request.text, this.label, providerRequest)"), "new provider tasks persist their replay request");
check(routed.includes("providerReplayRequest(task)"), "legacy provider cards can reconstruct a safe retry request");

if (!failed) {
  const directory = mkdtempSync(join(tmpdir(), "desktop-buddy-provider-retry-"));
  try {
    const localTsc = join(root, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
    const tscCommand = existsSync(localTsc) ? localTsc : "tsc";
    const tauriStub = join(directory, "tauri-core-stub.d.ts");
    writeFileSync(tauriStub, 'declare module "@tauri-apps/api/core" { export function invoke<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T>; }\n');
    execFileSync(tscCommand, [
      "--outDir", directory,
      "--rootDir", "src",
      "--target", "ES2020",
      "--lib", "ES2020,DOM",
      "--module", "commonjs",
      "--moduleResolution", "node",
      "--strict",
      "--skipLibCheck",
      tauriStub,
      "src/tasks/models/TaskTypes.ts",
      "src/tasks/storage/TaskStore.ts",
      "src/tasks/services/TaskService.ts",
    ], { cwd: root, stdio: "pipe", shell: process.platform === "win32" });

    const stubDir = join(directory, "node_modules", "@tauri-apps", "api");
    mkdirSync(stubDir, { recursive: true });
    writeFileSync(join(stubDir, "core.js"), "exports.invoke = async () => { throw new Error('native invoke should not run in preview test'); };\n");
    globalThis.window = { setTimeout: globalThis.setTimeout.bind(globalThis) };
    const require = createRequire(import.meta.url);
    const { TaskService, PROVIDER_CONVERSATION_EXECUTOR_KIND } = require(join(directory, "tasks", "services", "TaskService.js"));
    const service = new TaskService();
    await service.initialize();
    service.registerExecutor(PROVIDER_CONVERSATION_EXECUTOR_KIND, async (_task, context) => {
      await context.report(55, "Provider route selected");
      await context.report(85, "Provider response received");
      return { summary: "Retried provider answer", currentStep: "Provider retry completed" };
    });
    const providerTask = await service.startProviderRequest("What did you say?", "Test provider", { messages: [{ role: "user", content: "What did you say?" }] });
    await service.failProviderRequest(providerTask.id, new Error("Network request failed"));
    await service.retry(providerTask.id);
    const completed = await waitForTask(service, providerTask.id, task => task.status === "completed", 3_000);
    check(completed.status === "completed" && completed.progress === 100, "provider Retry runs an executor and reaches completed");
    check(completed.resultSummary === "Retried provider answer", "provider Retry stores the clean regenerated answer");

    const general = await service.create({ title: "Non replayable", source: "test" });
    await service.transition(general.id, "running", { progress: 20 });
    await service.transition(general.id, "failed", { errorMessage: "failed" });
    let rejected = false;
    try { await service.retry(general.id); } catch { rejected = true; }
    const unchanged = service.getSnapshot().tasks.find(task => task.id === general.id);
    check(rejected && unchanged?.status === "failed", "non-replayable Retry fails clearly instead of remaining queued");
  } catch (caught) {
    const detail = caught instanceof Error && "stderr" in caught && caught.stderr
      ? String(caught.stderr)
      : caught instanceof Error ? caught.message : String(caught);
    console.error(`FAIL  Provider retry runtime test: ${detail.trim()}`);
    failed = true;
  } finally {
    rmSync(directory, { recursive: true, force: true });
    delete globalThis.window;
  }
}

if (failed) process.exit(1);
console.log("\nProvider task Retry executor validation passed.");

async function waitForTask(service, id, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 25));
    await service.refresh();
    const task = service.getSnapshot().tasks.find(item => item.id === id);
    if (task && predicate(task)) return task;
  }
  throw new Error("Timed out waiting for provider retry task.");
}
