import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const requirements = [
  ["Companion engine retained", "src/epsilon/services/CompanionEngine.ts", /class CompanionEngine/],
  ["local event library retained", "src/epsilon/services/LocalEventLibrary.ts", /class LocalEventLibrary/],
  ["weighted scheduler retained", "src/epsilon/services/WeightedEventScheduler.ts", /class WeightedEventScheduler/],
  ["typing suppression retained", "src/epsilon/services/CooldownService.ts", /The user is actively typing/],
  ["silent hours retained", "src/epsilon/services/CooldownService.ts", /Silent hours are active/],
  ["comment limit retained", "src/epsilon/services/CooldownService.ts", /hourly comment limit/],
  ["screen sensitive blocking retained", "src/epsilon/services/ActiveWindowUnderstandingService.ts", /sensitive login, payment, identity/],
  ["screen screenshots remain opt-in", "src/epsilon/config/CompanionDefaults.ts", /shareActiveWindowImageWithAI:\s*false/],
  ["AI screen analysis remains opt-in", "src/epsilon/config/CompanionDefaults.ts", /screenAIAnalysisEnabled:\s*false/],
  ["password UIA exclusion retained", "src-tauri/src/epsilon.rs", /Current\.IsPassword/],
  ["screen image remains memory based", "src-tauri/src/epsilon.rs", /MemoryStream/],
  ["Companion speech queue retained", "src/ui/pages/DesktopBuddyOverlay.tsx", /speakCompanionMessage/],
  ["user/model voice priority retained", "src/services/voice-manager/VoiceConversationController.ts", /speakCompanionMessage/],
  ["Companion radial action retained", "src/ui/components/CharacterRadialMenu.tsx", /companion/],
  ["private mode retained", "src/ui/components/CharacterRadialMenu.tsx", /private/],
  ["memory adapter retained", "src/epsilon/services/RelationshipMemoryAdapter.ts", /MemoryServiceRelationshipAdapter/],
  ["role catalog retained", "src/epsilon/config/CompanionRoleCatalog.ts", /Girlfriend-style[\s\S]*Butler/],
  ["relationship role safety retained", "src/epsilon/config/CompanionRoleCatalog.ts", /non-sexual, non-possessive, non-exclusive/],
  ["AI provider routing retained", "src/ai/services/AIProviderService.ts", /hasConfiguredRoute/],
  ["vision capability retained", "src/ai/models/AIProviderTypes.ts", /AIImageAttachment/],
  ["native screen command retained", "src-tauri/src/lib.rs", /epsilon_read_active_window_context/],
  ["battery awareness retained", "src-tauri/src/epsilon.rs", /GetSystemPowerStatus/],
  ["Wi-Fi awareness retained", "src-tauri/src/epsilon.rs", /netsh/],
];

let passed = 0;
const failures = [];
for (const [label, relative, marker] of requirements) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) {
    failures.push(`${label}: missing ${relative}`);
    console.error(`FAIL: ${label}`);
    continue;
  }
  const text = fs.readFileSync(file, "utf8");
  if (!marker.test(text)) {
    failures.push(`${label}: marker missing in ${relative}`);
    console.error(`FAIL: ${label}`);
    continue;
  }
  console.log(`PASS: ${label}`);
  passed += 1;
}

console.log(`\nEpsilon Foundation 4 regression: ${passed}/${requirements.length} checks passed.`);
if (failures.length > 0) {
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
