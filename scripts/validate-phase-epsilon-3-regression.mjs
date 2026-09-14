import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const checks = [
  ["Companion radial action", "src/ui/components/CharacterRadialMenu.tsx", /"companion"/],
  ["Adaptive radial placement", "src/ui/components/CharacterRadialMenu.tsx", /radialPlacement/],
  ["Companion speech queue", "src/ui/pages/DesktopBuddyOverlay.tsx", /pendingCompanionSpeechRef/],
  ["Companion speech API", "src/services/voice-manager/VoiceConversationController.ts", /speakCompanionMessage/],
  ["Voice build hotfix retained", "src/services/voice-manager/VoiceConversationController.ts", /getSnapshot\(\)\.phase !== "error"/],
  ["Existing user speech priority", "src/ui/pages/DesktopBuddyOverlay.tsx", /voiceSnapshot\.phase/],
  ["Existing cursor tracker", "src/ui/pages/DesktopBuddyOverlay.tsx", /GlobalCursorTracker/],
  ["Existing keyboard monitor", "src/ui/pages/DesktopBuddyOverlay.tsx", /GlobalKeyboardActivityMonitor/],
  ["Existing idle monitor", "src/ui/pages/DesktopBuddyOverlay.tsx", /SystemIdleMonitor/],
  ["Existing drag physics", "src/ui/pages/DesktopBuddyOverlay.tsx", /WindowDragPhysics|drag/],
  ["Existing MemoryService", "src/ui/pages/DesktopBuddyOverlay.tsx", /new MemoryService\(\)/],
  ["Existing relationship memory adapter", "src/ui/pages/DesktopBuddyOverlay.tsx", /MemoryServiceRelationshipAdapter/],
  ["Existing AIProviderService", "src/ui/pages/DesktopBuddyOverlay.tsx", /new AIProviderService\(\)/],
  ["Existing task service", "src/ui/pages/DesktopBuddyOverlay.tsx", /new TaskService\(\)/],
  ["Existing personality service", "src/ui/pages/DesktopBuddyOverlay.tsx", /new PersonalityService\(\)/],
  ["Existing security system", "src/ui/pages/DesktopBuddyOverlay.tsx", /agentSystem\.security/],
  ["Existing Companion context generator", "src/ui/pages/DesktopBuddyOverlay.tsx", /ProviderAIContextGenerator/],
  ["Existing local-first ordering", "src/epsilon/services/CompanionEngine.ts", /const localReaction = this\.library\.resolve/],
  ["Existing AI hourly limit", "src/epsilon/services/CompanionEngine.ts", /aiContextMaxPerHour/],
  ["Existing AI failure backoff", "src/epsilon/services/CompanionEngine.ts", /10 \* 60_000/],
  ["Existing silent ambient reactions", "src/epsilon/services/LocalEventLibrary.ts", /ambient-animation/],
  ["Existing native awareness command", "src-tauri/src/lib.rs", /epsilon_get_desktop_snapshot/],
  ["Existing tray setup", "src-tauri/src/lib.rs", /tray|Tray/],
  ["Foundation 1 validator retained", "scripts/validate-phase-epsilon-1.mjs", /Epsilon/],
  ["Foundation 1 regression retained", "scripts/validate-phase-epsilon-regression.mjs", /regression|Regression/],
  ["Foundation 2 validator retained", "scripts/validate-phase-epsilon-2.mjs", /Foundation 2/],
  ["Foundation 2 regression retained", "scripts/validate-phase-epsilon-2-regression.mjs", /protected-baseline|regression/i],
  ["Build command retained", "package.json", /"build":\s*"tsc && vite build"/],
  ["Tauri command retained", "package.json", /"tauri":\s*"tauri"/],
];

let failures = 0;
for (const [label, relative, pattern] of checks) {
  const file = path.join(root, relative);
  const okay = fs.existsSync(file) && pattern.test(fs.readFileSync(file, "utf8"));
  console.log(`${okay ? "PASS" : "FAIL"}: ${label}`);
  if (!okay) failures += 1;
}
if (failures > 0) process.exit(1);
console.log(`\nPASS: ${checks.length} Epsilon and protected-baseline regression checks passed.`);
