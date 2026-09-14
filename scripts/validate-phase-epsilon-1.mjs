import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const failures = [];
const checks = [];

function read(relative) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) {
    failures.push(`Missing ${relative}`);
    return "";
  }
  return fs.readFileSync(file, "utf8");
}

function expect(relative, patterns) {
  const source = read(relative);
  for (const [label, pattern] of patterns) {
    const passed = typeof pattern === "string" ? source.includes(pattern) : pattern.test(source);
    checks.push([`${relative}: ${label}`, passed]);
    if (!passed) failures.push(`${relative}: ${label}`);
  }
}

expect("src/ui/components/CharacterRadialMenu.tsx", [
  ["Companion action type", '"companion"'],
  ["Companion radial control", /id:\s*"companion"/],
]);
expect("src/ui/components/CharacterQuickPanel.tsx", [
  ["CompanionPanel import", 'from "./CompanionPanel"'],
  ["Companion render branch", 'action === "companion"'],
  ["Companion panel title", 'case "companion": return "Companion";'],
]);
expect("src/ui/pages/DesktopBuddyOverlay.tsx", [
  ["Companion engine", "new CompanionEngine"],
  ["Persistent companion settings", "saveCompanionPreferences"],
  ["Typing context bridge", "updateKeyboardActivity"],
  ["Idle context bridge", "updateIdleMs(change.idleMs)"],
  ["Character reaction bridge", "emitCompanionAnimation(animationEngine, reaction)"],
  ["Compile completion bridge", 'ingestExternalEvent("compile-finished"'],
]);
expect("src/epsilon/services/DesktopAwarenessService.ts", [
  ["Native snapshot command", 'invoke<NativeDesktopSnapshot>("epsilon_get_desktop_snapshot")'],
  ["Privacy title gate", 'privacyMode === "window-titles"'],
  ["No key content capture", /updateKeyboardActivity\(active: boolean\)/],
]);
expect("src/epsilon/services/ContextDetector.ts", [
  ["Low battery", '"battery-low"'],
  ["Unplugged", '"laptop-unplugged"'],
  ["Wi-Fi disconnect", '"wifi-disconnected"'],
  ["Long idle", '"long-idle"'],
  ["40-minute typing", /40 \* 60_000/],
  ["Midnight", '"midnight"'],
  ["Lunch time", '"lunch-time"'],
]);
expect("src/epsilon/services/CooldownService.ts", [
  ["Hourly cap", "maxCommentsPerHour"],
  ["Typing suppression", "userTyping"],
  ["Silent hours", "isInsideSilentHours"],
  ["Sleep mode", "preferences.sleepMode"],
]);
expect("src/epsilon/services/LocalEventLibrary.ts", [
  ["Silent reactions", 'delivery: "silent"'],
  ["Emotion", "emotion:"],
  ["Expression", "expression:"],
  ["Voice style", "voiceStyle:"],
  ["Eye movement", "eyeMovement:"],
  ["Head movement", "headMovement:"],
]);
expect("src-tauri/src/lib.rs", [
  ["Epsilon module", "mod epsilon;"],
  ["Native command import", /use epsilon::\{[\s\S]*epsilon_get_desktop_snapshot/],
  ["Native command registration", /generate_handler!\[[\s\S]*epsilon_get_desktop_snapshot/],
]);
expect("src-tauri/src/epsilon.rs", [
  ["Foreground window", "GetForegroundWindow"],
  ["Battery state", "GetSystemPowerStatus"],
  ["Wi-Fi state", 'args(["wlan", "show", "interfaces"])'],
  ["Hidden netsh process", "CREATE_NO_WINDOW"],
]);
expect("src/ui/components/CompanionPanel.tsx", [
  ["All requested controls", "Enable Companion Mode"],
  ["Privacy rules", "Privacy rule"],
  ["Silent hours", "Silent hours"],
  ["Sleep mode", "Sleep mode"],
  ["Manual test events", "Epsilon test events"],
]);

for (const [label, passed] of checks) console.log(`${passed ? "PASS" : "FAIL"}  ${label}`);
if (failures.length > 0) {
  console.error(`\nPhase Epsilon validator failed (${failures.length} checks).`);
  process.exit(1);
}
console.log(`\nPhase Epsilon Foundation 1 validator passed (${checks.length} checks).`);
console.log("Run npm run build and cargo check next; this validator intentionally does not pretend to replace compilation.");
