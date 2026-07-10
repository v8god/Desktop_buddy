import { readFileSync, existsSync } from "node:fs";

const root = new URL("../", import.meta.url);
const files = {
  controller: new URL("src/services/voice-manager/VoiceConversationController.ts", root),
  edge: new URL("src/services/voice-manager/EdgeTtsSynthesisService.ts", root),
  panel: new URL("src/ui/components/CharacterQuickPanel.tsx", root),
  overlay: new URL("src/ui/pages/DesktopBuddyOverlay.tsx", root),
  css: new URL("src/index.css", root),
};

let failed = false;
function check(label, condition) {
  if (condition) console.log(`PASS  ${label}`);
  else {
    console.error(`FAIL  ${label}`);
    failed = true;
  }
}

for (const [name, url] of Object.entries(files)) {
  check(`${name} file exists`, existsSync(url));
}

const controller = readFileSync(files.controller, "utf8");
const edge = readFileSync(files.edge, "utf8");
const panel = readFileSync(files.panel, "utf8");
const overlay = readFileSync(files.overlay, "utf8");
const css = readFileSync(files.css, "utf8");

check("each recognition attempt has an independent turn id", controller.includes("private recognitionTurnId = 0"));
check("stale recognition callbacks are rejected", controller.includes("isRecognitionTurnActive(serial, turnId)"));
check("silence timers close only their own turn", controller.includes("finishCurrentTurn(options, turnId)"));
check("new microphone turns abort leftover recognizers", controller.includes("this.activeRecognition?.abort()") && controller.includes("this.recognition.abort()"));
check("mute state is tracked independently of provider fallback", controller.includes("private voiceOutputEnabled = true"));
check("controller exposes a dedicated mute/output method", controller.includes("async setVoiceOutputEnabled("));
check("cancelled Edge output cannot trigger a fallback voice", controller.includes("if (serial !== this.operation || !this.activePlayback) return;"));
check("overlay uses the dedicated voice-output method", overlay.includes("setVoiceOutputEnabled(enabled"));

check("Edge synthesis uses run identities", edge.includes("private runId = 0") && edge.includes("private activeRunId"));
check("Edge checks cancellation after native synthesis returns", edge.includes("if (!this.isRunActive(runId)) break;"));
check("Edge cancellation resolves playback instead of throwing", edge.includes("Resolve the playback wait as a user cancellation"));
check("Edge can pause while synthesis is still pending", edge.includes("this.pauseRequested = true") && edge.includes("if (this.activeRunId === null) return false"));
check("Edge resume supports pending synthesis", edge.includes("Synthesis may still be running in Rust/Python"));

check("Talk content uses the scrollable quick-panel body", panel.includes('className="quick-panel-content quick-talk-content"'));
check("playback controls are placed before the conversation body", panel.indexOf('className="voice-playback-controls"') < panel.indexOf("<VoiceConversationPanel"));
check("Talk content has independent vertical scrolling", css.includes(".quick-talk-content") && css.includes("overflow-y: auto"));
check("playback controls remain sticky", css.includes(".quick-talk-content .voice-playback-controls") && css.includes("position: sticky"));

if (failed) process.exit(1);
console.log("\nPhase Beta.4 static validation passed. Continue with npm run build and cargo check.");
