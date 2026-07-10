import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const required = [
  "src/services/voice-manager/CharacterLanguageStyle.ts",
  "src/services/voice-manager/VoiceConversationController.ts",
  "src/services/voice-manager/EdgeVoiceResolver.ts",
  "src/services/voice-manager/EdgeTtsSynthesisService.ts",
  "src/services/preferences/BuddyPreferenceStore.ts",
  "src/ai/agents/RoutedProviderVoiceAgent.ts",
  "src/memory/agents/MemoryAwareVoiceAgent.ts",
  "src/ui/components/CharacterQuickPanel.tsx",
  "src/ui/pages/DesktopBuddyOverlay.tsx",
  "src-tauri/src/lib.rs",
  "docs/PHASE_BETA_3_GENDER_LISTENING_PLAYBACK.md",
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

const types = file("src/services/voice-manager/VoiceConversationTypes.ts");
const preferences = file("src/services/preferences/BuddyPreferenceStore.ts");
const genderStyle = file("src/services/voice-manager/CharacterLanguageStyle.ts");
const language = file("src/services/voice-manager/LanguageIntentResolver.ts");
const presets = file("src/services/voice-manager/ConversationPresetLibrary.ts");
const controller = file("src/services/voice-manager/VoiceConversationController.ts");
const edgeResolver = file("src/services/voice-manager/EdgeVoiceResolver.ts");
const edgeService = file("src/services/voice-manager/EdgeTtsSynthesisService.ts");
const routed = file("src/ai/agents/RoutedProviderVoiceAgent.ts");
const memoryAgent = file("src/memory/agents/MemoryAwareVoiceAgent.ts");
const panel = file("src/ui/components/CharacterQuickPanel.tsx");
const overlay = file("src/ui/pages/DesktopBuddyOverlay.tsx");
const css = file("src/index.css");
const rust = file("src-tauri/src/lib.rs");

check(/characterGender\?: VoiceGenderHint/.test(types), "character gender is part of normalized AI requests");
check(/buildCharacterGenderInstruction/.test(genderStyle + routed), "routed AI receives character-gender grammar instructions");
check(/Do not infer or change the user's gender/.test(genderStyle), "character gender is kept separate from the user's gender");
check(/कर रही हूँ/.test(genderStyle) && /कर रहा हूँ/.test(genderStyle), "Hindi feminine and masculine self-reference examples exist");
check(/поняла/.test(genderStyle) && /понял/.test(genderStyle), "Russian feminine and masculine self-reference examples exist");
check(/speakerGender/.test(language + memoryAgent + controller), "language commands preserve the active character gender");
check(/matchConversationPreset\([\s\S]*characterGender/.test(memoryAgent), "local presets receive the active character gender");
check(/pushByIdForGender/.test(edgeResolver) && /Never cross the selected character gender/.test(edgeResolver), "saved Edge voices cannot override the selected character gender");
check(/voicesForLanguage\([\s\S]*preferredGender/.test(panel), "voice settings filter the catalogue by active gender");
check(/VoicePlaybackState = "idle" \| "playing" \| "paused"/.test(types), "playback state supports manual pause and resume");
check(/pauseSpeaking\(\)/.test(controller) && /resumeSpeaking\(\)/.test(controller), "controller exposes pause and resume");
check(/interruptSpeaking\(/.test(controller) && /restartResponse\(/.test(controller), "controller exposes stop and restart");
check(/pause\(\): boolean/.test(edgeService) && /async resume\(\): Promise<boolean>/.test(edgeService), "Edge playback has native pause/resume support");
check(/>Pause<\/button>/.test(panel) && />Resume<\/button>/.test(panel) && />Stop<\/button>/.test(panel) && />Restart<\/button>/.test(panel), "Talk tab contains all manual playback controls");
check(/voice-playback-controls/.test(css), "playback controls are styled");
check(/voiceNoSpeechRetryLimit: 3/.test(preferences), "default no-speech limit is three attempts");
check(/voiceNoSpeechRetryLimit/.test(types + preferences + panel + overlay), "editable no-speech attempt limit is wired end to end");
check(/voiceNoSpeechTimeoutMs/.test(types + preferences + controller + panel + overlay), "editable no-speech timeout is wired end to end");
check(/I didn't catch that\. Can you repeat that again\?/.test(genderStyle), "requested English no-speech prompt is present");
check(/handleNoSpeech/.test(controller) && /consecutiveNoSpeechCount/.test(controller), "consecutive empty turns are counted and handled");
check(/Continuous listening stopped after/.test(controller), "continuous mode reports automatic shutdown after the configured limit");
check(/Prompt when nothing is heard/.test(panel) && /Stop after empty attempts/.test(panel), "Talk tab exposes the no-speech safety controls");
check(/keyboardMonitor\.start/.test(overlay) && !/voiceSnapshot\.phase\s*!==\s*"idle"[\s\S]{0,220}keyboardMonitor\.stop/.test(overlay), "keyboard monitoring is no longer disabled by voice activity");
check(/Typing is the full-body motion layer/.test(overlay) && /setVoiceActivity/.test(overlay), "typing motion and voice mouth activity are composed independently");
check(/if \(keyboardStatus\.typing\)[\s\S]{0,120}user:typing-started/.test(overlay), "typing remains the visible motion while speech is active");
check(/isEditableElementFocused\(\)/.test(overlay) && /keyboardTypingRef\.current/.test(overlay), "frontend PTT ignores editable fields and active typing");
check(/windows-key-edge-poll-v4-smart-ptt/.test(rust), "native keyboard detector identifies the smart PTT revision");
check(/Duration::from_millis\(500\)/.test(rust), "native PTT requires a deliberate 500 ms hold");
check(/recent_non_space_activity\(1_000\)/.test(rust), "native PTT suppresses Space during recent typing");
check(/modifier_key_down/.test(rust), "modified Space shortcuts do not activate PTT");
check(!/AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}/.test(
  types + preferences + genderStyle + language + presets + controller + edgeResolver + edgeService + routed + memoryAgent + panel + overlay + rust,
), "no obvious API credential is embedded in Beta.3 files");

if (failed) process.exit(1);
console.log("\nPhase Beta.3 static validation passed. Continue with npm run build and cargo check.");
