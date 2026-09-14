import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
let passed = 0;
let failed = 0;

const requiredFiles = [
  "src/epsilon/config/CompanionRoleCatalog.ts",
  "src/epsilon/services/ActiveWindowUnderstandingService.ts",
  "src/epsilon/services/ScreenContextAnalyzer.ts",
  "PROJECT_PHASE_ROADMAP_PHASE_EPSILON_FOUNDATION_3.md",
  "PROJECT_STATE_LEDGER_PHASE_EPSILON_FOUNDATION_3.md",
  "PHASE_EPSILON_FOUNDATION_3_TESTING.md",
];
for (const file of requiredFiles) checkFile(file);

check("Role types include model-aware catalog", "src/epsilon/models/CompanionTypes.ts", /CompanionRoleCatalogMode[\s\S]*CompanionRolePreset/);
check("Female role presets are present", "src/epsilon/config/CompanionRoleCatalog.ts", /id:\s*"girlfriend"[\s\S]*id:\s*"sister"/);
check("Male role presets are present", "src/epsilon/config/CompanionRoleCatalog.ts", /id:\s*"boyfriend"[\s\S]*id:\s*"brother"/);
check("Professional role presets are present", "src/epsilon/config/CompanionRoleCatalog.ts", /id:\s*"secretary"[\s\S]*id:\s*"attendant"[\s\S]*id:\s*"butler"/);
check("Romantic-style presets explicitly forbid sexual content", "src/epsilon/config/CompanionRoleCatalog.ts", /non-sexual/);
check("Romantic-style presets explicitly forbid possessiveness", "src/epsilon/config/CompanionRoleCatalog.ts", /non-possessive/);
check("Friend role forbids exclusivity", "src/epsilon/config/CompanionRoleCatalog.ts", /Do not claim exclusivity/);
check("Roles follow current character by default", "src/epsilon/config/CompanionDefaults.ts", /roleCatalogMode:\s*"follow-character"/);
check("Standard role is default", "src/epsilon/config/CompanionDefaults.ts", /rolePreset:\s*"standard"/);
check("Preference store validates role catalog mode", "src/epsilon/services/CompanionPreferenceStore.ts", /roleCatalogMode/);
check("Preference store validates role preset", "src/epsilon/services/CompanionPreferenceStore.ts", /rolePreset/);
check("Panel exposes role catalog selection", "src/ui/components/CompanionPanel.tsx", /Role catalog/);
check("Panel exposes Companion role selection", "src/ui/components/CompanionPanel.tsx", /Companion role/);
check("Panel filters role choices by effective model gender", "src/ui/components/CompanionPanel.tsx", /roleOptionsForGender/);
check("Overlay updates Companion character gender", "src/ui/pages/DesktopBuddyOverlay.tsx", /updateCharacterGender/);
check("Normal conversation receives role context", "src/ui/pages/DesktopBuddyOverlay.tsx", /buildCompanionRoleSystemContext/);
check("Local event wording is adapted through role preset", "src/epsilon/services/LocalEventLibrary.ts", /adaptLocalTextForRole/);
check("AI context receives role safety context", "src/epsilon/services/AIContextGenerator.ts", /buildCompanionRoleSystemContext/);

check("Screen understanding modes exist", "src/epsilon/models/CompanionTypes.ts", /CompanionScreenUnderstandingMode/);
check("Screen understanding defaults to on-demand", "src/epsilon/config/CompanionDefaults.ts", /screenUnderstandingMode:\s*"on-demand"/);
check("AI screen analysis is opt-in", "src/epsilon/config/CompanionDefaults.ts", /screenAIAnalysisEnabled:\s*false/);
check("Image sharing is separately opt-in", "src/epsilon/config/CompanionDefaults.ts", /shareActiveWindowImageWithAI:\s*false/);
check("Sensitive-screen blocking defaults on", "src/epsilon/config/CompanionDefaults.ts", /blockSensitiveScreens:\s*true/);
check("Password managers are blocked by default", "src/epsilon/config/CompanionDefaults.ts", /1password[\s\S]*bitwarden[\s\S]*keepass[\s\S]*lastpass/);
check("Native active-window command is invoked", "src/epsilon/services/ActiveWindowUnderstandingService.ts", /epsilon_read_active_window_context/);
check("Capture is active-window scoped", "src-tauri/src/epsilon.rs", /GetForegroundWindow/);
check("Native capture protects against foreground race", "src-tauri/src/epsilon.rs", /foreground application changed before the privacy-checked capture began/i);
check("Accessibility reader excludes password elements", "src-tauri/src/epsilon.rs", /Current\.IsPassword/);
check("Window image stays in memory", "src-tauri/src/epsilon.rs", /MemoryStream/);
check("Window image is downscaled", "src-tauri/src/epsilon.rs", /1280\.0[\s\S]*720\.0/);
check("No screenshot file writer is present", "src-tauri/src/epsilon.rs", source => !/WriteAllBytes|File\.Write|fs::write\([^\n]*image/iu.test(source));
check("Native active-window command is registered", "src-tauri/src/lib.rs", /epsilon_read_active_window_context/);
check("Screen sanitizer redacts email", "src/epsilon/services/ActiveWindowUnderstandingService.ts", /\[email\]/);
check("Screen sanitizer redacts local paths", "src/epsilon/services/ActiveWindowUnderstandingService.ts", /\[local path\]/);
check("Screen sanitizer drops secret lines", "src/epsilon/services/ActiveWindowUnderstandingService.ts", /api\[_ -\]\?key|access\[_ -\]\?token/);
check("Sensitive login/payment contexts are blocked", "src/epsilon/services/ActiveWindowUnderstandingService.ts", /login, payment, identity, or private-browsing/i);
check("Automatic capture avoids active typing", "src/epsilon/services/CompanionEngine.ts", /!awareness\.keyboardActive/);
check("Screen analysis has a separate hourly limit", "src/epsilon/services/ActiveWindowUnderstandingService.ts", /screenAIAnalysisMaxPerHour/);
check("Provider vision route is required for images", "src/epsilon/services/ScreenContextAnalyzer.ts", /\["text", "vision"\]/);
check("Screen AI prompt forbids hidden-content inference", "src/epsilon/services/ScreenContextAnalyzer.ts", /Do not infer hidden content/);
check("Provider request type accepts image attachments", "src/ai/models/AIProviderTypes.ts", /AIImageAttachment[\s\S]*images\?/);
check("Rust provider validates image attachments", "src-tauri/src/ai_provider.rs", /validate_image_attachments/);
check("Rust provider adds vision requirement", "src-tauri/src/ai_provider.rs", /required_capabilities\.push\("vision"/);
check("OpenAI-compatible vision payload exists", "src-tauri/src/ai_provider.rs", /"image_url"/);
check("Anthropic vision payload exists", "src-tauri/src/ai_provider.rs", /"type":\s*"base64"/);
check("Gemini vision payload exists", "src-tauri/src/ai_provider.rs", /"inlineData"/);
check("Provider UI exposes vision capability", "src/ui/components/AIProviderPanel.tsx", /image \/ vision input/i);
check("Panel exposes active-window modes", "src/ui/components/CompanionPanel.tsx", /Active-window understanding/);
check("Panel exposes explicit image-sharing permission", "src/ui/components/CompanionPanel.tsx", /Share active-window image with AI/);
check("Panel provides Read active window now action", "src/ui/components/CompanionPanel.tsx", /Read active window now/);
check("Engine routes screen context to existing scheduler", "src/epsilon/services/CompanionEngine.ts", /windowUnderstanding\.capture[\s\S]*scheduler\.choose/);
check("Screen reaction uses existing reaction bridge", "src/epsilon/services/CompanionReactionBridge.ts", /screen-context/);
check("Unsupported escaped-quote regex is absent", "src", sourceTree => !sourceTree.includes("[\\s\\\"'`*_#-]"), true);
check("Package has Epsilon 3 validator command", "package.json", /validate:epsilon3/);

console.log(`\nPhase Epsilon Foundation 3 validator: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);

function checkFile(relative) {
  const full = path.join(root, relative);
  if (fs.existsSync(full)) pass(`Found ${relative}`);
  else fail(`Missing ${relative}`);
}

function check(label, relative, matcher, recursive = false) {
  const full = path.join(root, relative);
  if (!fs.existsSync(full)) return fail(`${label}: missing ${relative}`);
  const source = recursive ? readTree(full) : fs.readFileSync(full, "utf8");
  const okay = typeof matcher === "function" ? matcher(source) : matcher.test(source);
  if (okay) pass(label); else fail(label);
}

function readTree(target) {
  if (fs.statSync(target).isFile()) return fs.readFileSync(target, "utf8");
  return fs.readdirSync(target, { withFileTypes: true })
    .filter(entry => entry.name !== "node_modules")
    .map(entry => readTree(path.join(target, entry.name)))
    .join("\n");
}

function pass(label) { passed += 1; console.log(`PASS: ${label}`); }
function fail(label) { failed += 1; console.error(`FAIL: ${label}`); }
