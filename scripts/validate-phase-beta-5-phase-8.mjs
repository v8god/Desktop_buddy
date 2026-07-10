import { existsSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const files = {
  presets: new URL("src/services/voice-manager/ConversationPresetLibrary.ts", root),
  controller: new URL("src/services/voice-manager/VoiceConversationController.ts", root),
  overlay: new URL("src/ui/pages/DesktopBuddyOverlay.tsx", root),
  female: new URL("src/config/personalities/female.default.json", root),
  male: new URL("src/config/personalities/male.default.json", root),
  personalityService: new URL("src/personality/services/PersonalityService.ts", root),
  personalityPanel: new URL("src/ui/components/PersonalityPanel.tsx", root),
  envelope: new URL("src/ai/models/AIConversationEnvelope.ts", root),
  routedAgent: new URL("src/ai/agents/RoutedProviderVoiceAgent.ts", root),
  memoryService: new URL("src/memory/services/MemoryService.ts", root),
  memoryAgent: new URL("src/memory/agents/MemoryAwareVoiceAgent.ts", root),
  taskTypes: new URL("src/tasks/models/TaskTypes.ts", root),
  taskService: new URL("src/tasks/services/TaskService.ts", root),
  taskStore: new URL("src/tasks/storage/TaskStore.ts", root),
  taskPanel: new URL("src/ui/components/TaskMonitorPanel.tsx", root),
  rustTasks: new URL("src-tauri/src/tasks.rs", root),
  rustLib: new URL("src-tauri/src/lib.rs", root),
};

let failed = false;
function check(label, condition) {
  if (condition) console.log(`PASS  ${label}`);
  else {
    console.error(`FAIL  ${label}`);
    failed = true;
  }
}

for (const [name, url] of Object.entries(files)) check(`${name} file exists`, existsSync(url));
const text = Object.fromEntries(Object.entries(files).map(([name, url]) => [name, readFileSync(url, "utf8")]));

check("casual stop detector is exported", text.presets.includes("export function detectCasualStopPresetId"));
check("goodbye variants are recognized", /good bye\|goodbye/.test(text.presets) && text.presets.includes("bye bye"));
check("multilingual normalization preserves combining marks", text.presets.includes("\\p{M}"));
check("shutdown and shut-up variants are recognized", text.presets.includes("shut up") && text.presets.includes("shut down") && text.presets.includes("shutdown"));
check("explicit computer shutdown is excluded", text.presets.includes("isExplicitComputerShutdown(normalized)"));
check("casual stop runs before provider response", text.controller.indexOf("detectCasualStopPresetId(requestText)") < text.controller.indexOf("await this.agent.respond"));
check("casual stop disables continuous listening", text.controller.includes("this.continuousRequested = false") && text.controller.includes("Casual conversation stopped."));
check("runtime options can update during an active session", text.controller.includes("updateRuntimeOptions(options") && text.overlay.includes("voiceController.updateRuntimeOptions(voiceOptions)"));
check("no-speech recovery reads current runtime options", text.controller.includes("const runtimeOptions = this.currentOptions ?? options") && text.controller.includes("runtimeOptions.noSpeechRetryLimit"));

for (const [label, key] of [["female", "female"], ["male", "male"]]) {
  try {
    const profile = JSON.parse(text[label]);
    check(`${label} factory personality JSON parses`, Boolean(profile.id && profile.tone && profile.behaviour));
    check(`${label} factory personality contains gender rule`, profile.systemRules.some(rule => String(rule).toLowerCase().includes(key === "female" ? "feminine" : "masculine")));
  } catch {
    check(`${label} factory personality JSON parses`, false);
  }
}
check("factory personalities are source-editable files", text.personalityService.includes("female.default.json") && text.personalityService.includes("male.default.json"));
check("personality supports save and factory reset", text.personalityService.includes("async save(") && text.personalityService.includes("async reset("));
check("personality UI exposes tone, behaviour, save, and reset", text.personalityPanel.includes("TONE_FIELDS") && text.personalityPanel.includes("BEHAVIOUR_FIELDS") && text.personalityPanel.includes("Save personality") && text.personalityPanel.includes("Reset to factory"));
check("personality behaviour switches affect the AI context", text.personalityService.includes("behaviourInstructions(profile.behaviour)"));

check("AI output uses a structured envelope", text.envelope.includes("parseAIConversationEnvelope") && text.envelope.includes("Return exactly one JSON object"));
check("AI reactions are restricted to approved values", text.envelope.includes("const MOODS = new Set") && text.envelope.includes("const MOTIONS = new Set") && text.envelope.includes("const EXPRESSIONS = new Set"));
check("provider receives personality and memory instructions", text.routedAgent.includes("personalityContext") && text.routedAgent.includes("memoryContext"));
check("overlay dispatches validated AI reactions", text.overlay.includes('source: "phase8-ai-reaction"') && text.overlay.includes("responseReaction"));
check("typing retains priority over AI reaction", text.overlay.includes("keyboardStatus.typing") && text.overlay.includes("responseReaction"));

check("AI memory proposals are bounded and sensitivity checked", (text.memoryService.includes("proposals.slice(0, 4)") || text.memoryService.includes("proposals.slice(0, 6)")) && text.memoryService.includes("containsSensitiveMemory(content)"));
check("uncertain AI memories enter review", text.memoryService.includes('const kind: MemoryEntryKind') && text.memoryService.includes('"candidate"'));
check("memory-aware agent ingests AI proposals", text.memoryAgent.includes("ingestAIProposals"));

check("task status model includes approval and interruption", text.taskTypes.includes('"waiting-for-user"') && text.taskTypes.includes('"interrupted"'));
check("task transitions are validated", text.taskService.includes("VALID_TRANSITIONS") && text.taskService.includes("Invalid task transition"));
check("task retries clear stale terminal timestamps", text.taskService.includes("currentIsTerminal") && text.taskService.includes("completedAt: nextIsTerminal ? now : currentIsTerminal ? null"));
check("task monitor includes success, approval, and failure simulations", text.taskPanel.includes('onRunDemo("success")') && text.taskPanel.includes('onRunDemo("approval")') && text.taskPanel.includes('onRunDemo("failure")'));
check("waiting tasks can be approved or rejected", text.taskPanel.includes(">Approve<") && text.taskPanel.includes('task.status === "waiting-for-user" ? "Reject" : "Cancel"'));
check("task storage uses Tauri persistence with browser preview fallback", text.taskStore.includes('invoke<TaskSnapshot>("task_initialize")') && text.taskStore.includes("previewTasks"));
check("task database uses SQLite WAL and event history", text.rustTasks.includes("PRAGMA journal_mode = WAL") && text.rustTasks.includes("CREATE TABLE IF NOT EXISTS task_events"));
check("unfinished tasks recover as interrupted", text.rustTasks.includes("Interrupted when Desktop Buddy closed"));
for (const command of ["task_initialize", "task_snapshot", "task_upsert", "task_append_event", "task_delete", "task_clear_completed"]) {
  check(`${command} registered`, text.rustLib.includes(command));
}

if (failed) process.exit(1);
console.log("\nPhase Beta.5 + Phase 8 foundation static validation passed. Continue with npm run build, cargo check, and the acceptance tests.");
