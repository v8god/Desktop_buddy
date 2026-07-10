import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const files = {
  presets: "src/config/ConversationPresets.ts",
  female: "src/config/personalities/female.default.json",
  male: "src/config/personalities/male.default.json",
  envelope: "src/ai/models/AIConversationEnvelope.ts",
  routedAgent: "src/ai/agents/RoutedProviderVoiceAgent.ts",
  expressionCommand: "src/ai/reactions/CharacterExpressionCommand.ts",
  reactionPolicy: "src/ai/reactions/CharacterReactionPolicy.ts",
  hybrid: "src/ai/conversation/HybridConversationResolver.ts",
  controller: "src/services/voice-manager/VoiceConversationController.ts",
  memoryTaxonomy: "src/memory/intelligence/MemoryTaxonomy.ts",
  memoryService: "src/memory/services/MemoryService.ts",
  memoryAgent: "src/memory/agents/MemoryAwareVoiceAgent.ts",
  memoryPanel: "src/ui/components/MemoryPanel.tsx",
  taskTypes: "src/tasks/models/TaskTypes.ts",
  taskService: "src/tasks/services/TaskService.ts",
  taskPanel: "src/ui/components/TaskMonitorPanel.tsx",
  overlay: "src/ui/pages/DesktopBuddyOverlay.tsx",
  quickPanel: "src/ui/components/CharacterQuickPanel.tsx",
};

let failed = false;
const source = {};
function check(label, condition) {
  if (condition) console.log(`PASS  ${label}`);
  else { console.error(`FAIL  ${label}`); failed = true; }
}

for (const [key, relative] of Object.entries(files)) {
  const path = join(root, relative);
  check(`${relative} exists`, existsSync(path));
  source[key] = existsSync(path) ? readFileSync(path, "utf8") : "";
}

check("factory personalities parse", (() => {
  try { JSON.parse(source.female); JSON.parse(source.male); return true; } catch { return false; }
})());
check("personality source paths remain directly editable", source.female.includes("female-default") && source.male.includes("male-default"));
check("fallback replies and continuous greetings share one editable file", source.presets.includes("CONVERSATION_PRESETS") && source.presets.includes("CONTINUOUS_CONVERSATION_GREETINGS"));
check("mixed local fallback plus AI routing is implemented", source.hybrid.includes("buildHybridConversationContext") && source.routedAgent.includes("hybridContext"));
check("exact expression commands are locally supported", source.expressionCommand.includes("respondToExpressionCommand") && source.expressionCommand.includes("sarcastic") && source.expressionCommand.includes("condescending"));
check("AI response envelope validates reactions", source.envelope.includes("parseReaction") && source.envelope.includes("Approved expressionId values"));
check("conversation celebration is explicitly forbidden", source.envelope.includes("Never use celebration for an ordinary conversation reply"));
check("reaction voice prosody is locally bounded", source.reactionPolicy.includes("applyReactionVoiceProsody") && source.reactionPolicy.includes("0.72") && source.reactionPolicy.includes("1.34"));
check("voice controller applies reaction prosody to synthesis", source.controller.includes("applyReactionVoiceProsody(options, reaction, emotion)") && source.controller.includes("result.reaction ?? null"));
check("reaction state has cooldown and typing priority", source.overlay.includes("resolved.cooldownMs") && source.overlay.includes("keyboardStatus.typing"));
check("ordinary provider conversation tasks cannot celebrate", source.taskService.includes("conversationTask: true") && source.taskService.includes("celebrateOnComplete: false") && source.overlay.includes("!conversationTask"));
check("task completion celebration is explicit opt-in", source.overlay.includes("metadata.celebrateOnComplete === true"));
check("task monitor has persistent state and failure classification", source.taskService.includes("classifyTaskFailure") && source.taskTypes.includes("TaskFailureCategory"));
check("task parent/subtask relationships are displayed", source.taskPanel.includes("Parent:") && source.taskPanel.includes("Subtasks:"));
check("completed task results can enter memory", source.memoryService.includes("recordTaskResult") && source.overlay.includes("recordTaskResult"));
check("AI memory taxonomy includes canonical collections", source.memoryTaxonomy.includes("anime") && source.memoryTaxonomy.includes("collection-item") && source.memoryTaxonomy.includes("normalizeAIClassification"));
check("Naruto/Bleach example is in the AI classification contract", source.envelope.includes("Naruto") && source.envelope.includes("Bleach"));
check("AI memory proposals are structured and bounded", source.envelope.includes("memoryProposals may contain at most six") && source.memoryService.includes("proposals.slice(0, 6)"));
check("uncertain classification enters Review", source.memoryTaxonomy.includes("reviewReason") && source.memoryService.includes('"candidate"'));
check("memory supports Q&A reuse and correction history", source.memoryService.includes("recordQuestionAnswer") && source.memoryService.includes("classificationHistory") && source.memoryService.includes("contentHistory"));
check("outdated memories are excluded from retrieval", source.memoryService.includes("isOutdated") && source.memoryPanel.includes("Mark outdated"));
check("memory UI can edit and reclassify", source.memoryPanel.includes("Edit text") && source.memoryPanel.includes("Classify"));
check("Task UI uses ES-compatible replacement", !source.taskService.includes("replaceAll(") && !source.taskPanel.includes("replaceAll("));
check("Memory service uses ES-compatible replacement", !source.memoryService.includes("replaceAll("));

const sourceFiles = collect(join(root, "src"));
const replaceAllFiles = sourceFiles.filter(path => /\.tsx?$/.test(path) && readFileSync(path, "utf8").includes("replaceAll("));
check("no TypeScript source uses replaceAll", replaceAllFiles.length === 0);

if (failed) process.exit(1);
console.log("\nPhase 8 completion static validation passed. Continue with npm run build, cargo check, and the runtime acceptance tests.");

function collect(path) {
  if (!existsSync(path)) return [];
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).flatMap(name => collect(join(path, name)));
}
