import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
let failures = 0;

checkFile("src/epsilon/services/CompanionReactionBridge.ts");
checkContains("src/ui/components/CharacterRadialMenu.tsx", "function radialPlacement(", "adaptive radial placement helper");
checkContains("src/ui/components/CharacterRadialMenu.tsx", "MAX_ITEMS_PER_RING = 8", "multi-ring radial capacity");
checkContains("src/ui/components/CharacterRadialMenu.tsx", "EXPANDED_RADIUS = 132", "eight-item spacing radius");
checkContains("src/ui/components/CharacterRadialMenu.tsx", "placement.radius", "placement radius usage");
checkContains("src/services/voice-manager/VoiceConversationController.ts", "async speakCompanionMessage(", "proactive voice entry point");
checkContains("src/services/voice-manager/VoiceConversationController.ts", 'this.snapshot.phase !== "idle"', "busy voice guard");
checkContains("src/services/voice-manager/VoiceConversationController.ts", "this.snapshot.continuousSessionActive", "continuous conversation priority guard");
checkContains("src/services/voice-manager/VoiceConversationController.ts", "this.snapshot.pushToTalkArmed", "push-to-talk priority guard");
checkContains("src/ui/pages/DesktopBuddyOverlay.tsx", "emitCompanionAnimation(animationEngine, reaction)", "event-aware animation routing");
checkContains("src/ui/pages/DesktopBuddyOverlay.tsx", "pendingCompanionSpeechRef", "pending Companion speech queue");
checkContains("src/ui/pages/DesktopBuddyOverlay.tsx", "voiceController.speakCompanionMessage", "Companion speech execution");
checkContains("src/ui/pages/DesktopBuddyOverlay.tsx", 'voiceSnapshot.phase !== "idle"', "overlay busy voice guard");
checkContains("src/ui/pages/DesktopBuddyOverlay.tsx", "COMPANION_SPEECH_TTL_MS", "stale comment expiry");
checkContains("src/epsilon/services/LocalEventLibrary.ts", 'stateId: "curious"', "visible unplugged reaction");
checkContains("src/epsilon/services/LocalEventLibrary.ts", 'stateId: "surprised"', "visible Wi-Fi reaction");
checkContains("src/epsilon/services/LocalEventLibrary.ts", 'stateId: "soft_smile"', "visible long-typing reaction");
checkContains("src/epsilon/services/LocalEventLibrary.ts", 'stateId: "notification"', "visible notification reaction");
checkContains("src/epsilon/services/CompanionReactionBridge.ts", 'animationEngine.emit("notification:received"', "notification animation event");
checkContains("src/epsilon/services/CompanionReactionBridge.ts", 'animationEngine.emit("system:low-battery"', "low-battery animation event");
checkContains("src/epsilon/services/CompanionReactionBridge.ts", 'animationEngine.emit("character:celebrate"', "compile celebration event");

const radial = read("src/ui/components/CharacterRadialMenu.tsx");
if (/const RADIUS = 116;/.test(radial)) fail("legacy fixed radius still controls the eight-item menu");
else pass("legacy single-radius layout replaced");

const overlay = read("src/ui/pages/DesktopBuddyOverlay.tsx");
if (/animationEngine\.emit\("character:state-requested",\s*\{\s*stateId: reaction\.stateId,\s*source: "epsilon-companion"/s.test(overlay)) {
  fail("old generic reaction animation route is still present");
} else pass("old generic animation route removed");

if (failures > 0) {
  console.error(`\nFAIL: ${failures} runtime hotfix validation check(s) failed.`);
  process.exit(1);
}
console.log("\nPASS: Epsilon Foundation 1 runtime hotfix validation completed.");

function checkFile(relative) {
  if (fs.existsSync(path.join(root, relative))) pass(`Found ${relative}`);
  else fail(`Missing ${relative}`);
}
function checkContains(relative, needle, label) {
  const source = read(relative);
  if (source.includes(needle)) pass(label);
  else fail(`${label} missing from ${relative}`);
}
function read(relative) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) {
    fail(`Missing ${relative}`);
    return "";
  }
  return fs.readFileSync(file, "utf8");
}
function pass(message) { console.log(`PASS: ${message}`); }
function fail(message) { failures += 1; console.error(`FAIL: ${message}`); }
