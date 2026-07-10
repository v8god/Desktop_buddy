import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const required = [
  "src/config/ConversationPresets.ts",
  "src/ai/agents/LocalUtilityResponder.ts",
  "src/services/voice-manager/ConversationPresetLibrary.ts",
  "src/services/voice-manager/SpeechTextSanitizer.ts",
  "src/services/voice-manager/EdgeTtsSynthesisService.ts",
  "voice-engine/requirements-edge.txt",
  "docs/PHASE_BETA_1_CONVERSATION_MEMORY_VOICE.md",
];

let failed = false;
function check(condition, message) {
  if (condition) console.log(`PASS  ${message}`);
  else {
    console.error(`FAIL  ${message}`);
    failed = true;
  }
}
function file(path) { return readFileSync(resolve(root, path), "utf8"); }

for (const path of required) check(existsSync(resolve(root, path)), `${path} exists`);

const agent = file("src/memory/agents/MemoryAwareVoiceAgent.ts");
const memory = file("src/memory/services/MemoryService.ts");
const routed = file("src/ai/agents/RoutedProviderVoiceAgent.ts");
const utility = file("src/ai/agents/LocalUtilityResponder.ts");
const presets = file("src/services/voice-manager/ConversationPresetLibrary.ts");
const sanitizer = file("src/services/voice-manager/SpeechTextSanitizer.ts");
const controller = file("src/services/voice-manager/VoiceConversationController.ts");
const types = file("src/services/voice-manager/VoiceConversationTypes.ts");
const preferences = file("src/services/preferences/BuddyPreferenceStore.ts");
const quickPanel = file("src/ui/components/CharacterQuickPanel.tsx");
const memoryPanel = file("src/ui/components/MemoryPanel.tsx");
const lib = file("src-tauri/src/lib.rs");

check(/respondToLocalUtility/.test(routed) && /local-system-clock/.test(utility), "time/date/time-zone questions use the local system clock");
check(/matchConversationPreset/.test(agent) && /!preset/.test(agent), "local presets are checked before routed AI and mixed inputs can fall through");
check(/isExplicitComputerShutdown/.test(presets) && /computer control is not enabled yet/iu.test(presets), "computer shutdown wording is separated from casual silence");
check(/casualStopCommandsEnabled/.test(types + preferences + controller + quickPanel), "casual stop-command toggle is wired end to end");
check(/sanitizeAssistantText/.test(routed + agent + controller) && /replace\(\/\\\*\+\/g/.test(sanitizer), "asterisk/Markdown cleanup is applied before display and speech");
check(/recognizerCensoredWord/.test(sanitizer + controller), "upstream browser speech censorship is reported honestly");
check(/durability: "episodic"/.test(memory) && /importanceClass/.test(memory), "safe conversation turns are stored as importance-labelled episodic memory");
check(/resolveTemporalWindow/.test(memory) && /Time-scoped episodic memory/.test(memory), "today/yesterday memory retrieval is present");
check(/semanticConceptCoverage/.test(memory), "preference/activity wording receives semantic alias matching");
check(/findReusableAnswer/.test(memory + agent) && /local-stable-answer-cache/.test(agent), "stable exact question-answer reuse is present");
check(!/I remember something related/iu.test(agent), "irrelevant-memory preface has been removed");
check(/updateEntryContent/.test(memory) && /onEdit/.test(memoryPanel), "user memory correction remains available");
check(/VoiceOutputSource = .*"edge"/.test(types), "Edge TTS is a selectable voice source");
check(/edge_tts_list_voices/.test(lib) && /edge_tts_synthesize/.test(lib), "Edge TTS Rust commands are registered");
check(/en-IN-NeerjaNeural/.test(lib) && /en-IN-PrabhatNeural/.test(lib), "Indian English Edge voices are included");
check(!/I remember something related/iu.test(routed + agent), "no ordinary reply is forced to recite a memory");

if (failed) process.exit(1);
console.log("\nPhase Beta.1 static validation passed. Continue with npm run build and cargo check.");
