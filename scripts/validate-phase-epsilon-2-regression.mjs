import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const checks = [
  ["Companion radial action", "src/ui/components/CharacterRadialMenu.tsx", /"companion"/],
  ["Adaptive radial placement", "src/ui/components/CharacterRadialMenu.tsx", /radialPlacement/],
  ["Companion speech queue", "src/ui/pages/DesktopBuddyOverlay.tsx", /pendingCompanionSpeechRef/],
  ["Companion speech API", "src/services/voice-manager/VoiceConversationController.ts", /speakCompanionMessage/],
  ["Voice TypeScript hotfix", "src/services/voice-manager/VoiceConversationController.ts", /getSnapshot\(\)\.phase !== "error"/],
  ["Existing cursor tracker", "src/ui/pages/DesktopBuddyOverlay.tsx", /GlobalCursorTracker/],
  ["Existing keyboard monitor", "src/ui/pages/DesktopBuddyOverlay.tsx", /GlobalKeyboardActivityMonitor/],
  ["Existing idle monitor", "src/ui/pages/DesktopBuddyOverlay.tsx", /SystemIdleMonitor/],
  ["Existing MemoryService", "src/ui/pages/DesktopBuddyOverlay.tsx", /new MemoryService\(\)/],
  ["Existing AIProviderService", "src/ui/pages/DesktopBuddyOverlay.tsx", /new AIProviderService\(\)/],
  ["Existing task service", "src/ui/pages/DesktopBuddyOverlay.tsx", /new TaskService\(\)/],
  ["Existing personality service", "src/ui/pages/DesktopBuddyOverlay.tsx", /new PersonalityService\(\)/],
  ["Existing security system", "src/ui/pages/DesktopBuddyOverlay.tsx", /agentSystem\.security/],
  ["Existing Companion reaction bridge", "src/epsilon/services/CompanionReactionBridge.ts", /emitCompanionAnimation/],
  ["Foundation 1 validator retained", "scripts/validate-phase-epsilon-1.mjs", /Epsilon/],
  ["Foundation 1 regression retained", "scripts/validate-phase-epsilon-regression.mjs", /regression|Regression/],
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
