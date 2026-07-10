import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const required = [
  "src/services/voice-manager/LanguageIntentResolver.ts",
  "src/services/voice-manager/EdgeVoiceResolver.ts",
  "src/services/voice-manager/MultilingualSpeechRecognitionService.ts",
  "src/services/voice-manager/EdgeTtsSynthesisService.ts",
  "voice-engine/whisper_bridge.py",
  "voice-engine/requirements-multilingual.txt",
  "docs/PHASE_BETA_2_MULTILINGUAL_EDGE.md",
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
const language = file("src/services/voice-manager/LanguageIntentResolver.ts");
const edgeResolver = file("src/services/voice-manager/EdgeVoiceResolver.ts");
const edgeService = file("src/services/voice-manager/EdgeTtsSynthesisService.ts");
const multilingual = file("src/services/voice-manager/MultilingualSpeechRecognitionService.ts");
const controller = file("src/services/voice-manager/VoiceConversationController.ts");
const routed = file("src/ai/agents/RoutedProviderVoiceAgent.ts");
const utility = file("src/ai/agents/LocalUtilityResponder.ts");
const panel = file("src/ui/components/CharacterQuickPanel.tsx");
const overlay = file("src/ui/pages/DesktopBuddyOverlay.tsx");
const rust = file("src-tauri/src/lib.rs");
const bridge = file("voice-engine/whisper_bridge.py");

check(/VoiceInputMode = "browser" \| "auto-multilingual"/.test(types), "browser and automatic multilingual input modes are declared");
check(/VoiceReplyLanguageMode = "follow-input" \| "fixed" \| "mixed"/.test(types), "follow, fixed, and mixed reply-language modes are declared");
check(/voiceInputLanguage/.test(preferences) && /voiceReplyLanguageMode/.test(preferences), "input and reply languages are stored separately");
check(/edgeVoiceByLanguage/.test(preferences + panel), "per-language Edge voice preferences are wired");
check(/resolveLanguageIntent/.test(language + controller), "spoken/typed language-switch commands are resolved before the AI call");
check(/from now on|अब से|de ahora en adelante|с этого момента/iu.test(language), "persistent language-change wording is recognized");
check(/remainingText/.test(language + controller), "one-turn inline language commands preserve the actual request");
check(/splitSentenceByScript/.test(language) && /mixed: true/.test(language), "mixed-script speech can be segmented by language");
check(/preferMultilingual/.test(edgeResolver + edgeService), "mixed Roman-language replies can prefer a multilingual Edge voice");
check(/edge_tts\.list_voices/.test(rust) && /voice-catalog\.json/.test(rust), "Edge voices are discovered dynamically and cached");
check(/attempts\.push\(\(input\.voice_id\.clone\(\), 0, 0\)\)/.test(rust), "the selected Edge voice is retried with neutral prosody");
check(/fallback_voice_ids/.test(rust) && /fallbackVoiceIds/.test(edgeService), "compatible Edge fallback voices are tried");
check(/edge-tts\.log/.test(rust) && /conciseSpeechError/.test(controller), "technical Edge details are logged while UI errors stay concise");
check(/edgeFallbackSource/.test(types + preferences + controller + panel), "system/gTTS/no-fallback selection is wired end to end");
check(/whisper_transcribe_audio/.test(rust + multilingual) && /faster_whisper/.test(bridge), "optional local faster-whisper transcription is wired");
check(/25 \* 1024 \* 1024/.test(rust), "multilingual microphone uploads to the backend have a size limit");
check(/audio stays local|No microphone audio is sent/iu.test(multilingual), "local-recognition privacy boundary is documented in code");
check(/buildReplyLanguageInstruction/.test(routed), "AI providers receive an explicit reply-language instruction");
check(/localTimeResponse/.test(utility) && /case "hi"/.test(utility), "local time/date utilities can answer in non-English languages");
check(/onRefreshEdgeVoices/.test(panel + overlay), "the settings catalogue refresh action is connected");
check(/--rate=\{rate:\+\}%/.test(rust) && !/--rate=\{rate:\+\}%%/.test(rust), "Edge rate uses one percent sign");
check(!/AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{20,}/.test(language + edgeService + multilingual + rust), "no obvious API credential is embedded in Beta.2 files");

if (failed) process.exit(1);
console.log("\nPhase Beta.2 static validation passed. Continue with npm run build and cargo check.");
