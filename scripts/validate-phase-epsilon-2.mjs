import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
let passed = 0;
let failed = 0;

checkFile("src/epsilon/services/PrivacyContextSanitizer.ts");
checkFile("src/epsilon/services/AIContextGenerator.ts");
checkFile("src/epsilon/services/RelationshipMemoryAdapter.ts");
checkFile("PROJECT_PHASE_ROADMAP_PHASE_EPSILON_FOUNDATION_2.md");
checkFile("PROJECT_STATE_LEDGER_PHASE_EPSILON_FOUNDATION_2.md");

check("Types contain application context settings", "src/epsilon/models/CompanionTypes.ts", /applicationContextReactionsEnabled[\s\S]*applicationContextDelayMinutes/);
check("Types contain AI and relationship settings", "src/epsilon/models/CompanionTypes.ts", /aiContextEnabled[\s\S]*aiContextMaxPerHour[\s\S]*relationshipMemoryEnabled[\s\S]*shareWindowTitlesWithAI/);
check("Snapshot exposes intelligence status", "src/epsilon/models/CompanionTypes.ts", /aiCommentsThisHour[\s\S]*intelligenceBusy[\s\S]*lastIntelligenceError/);
check("Defaults keep AI opt-in", "src/epsilon/config/CompanionDefaults.ts", /aiContextEnabled:\s*false/);
check("Defaults keep relationship memory opt-in", "src/epsilon/config/CompanionDefaults.ts", /relationshipMemoryEnabled:\s*false/);
check("Preference store sanitizes AI limit", "src/epsilon/services/CompanionPreferenceStore.ts", /aiContextMaxPerHour[\s\S]*integer\([^\n]+0,\s*10/);
check("Context detector requires dwell time", "src/epsilon/services/ContextDetector.ts", /applicationContextDelayMinutes \* 60_000/);
check("Context detector ignores Desktop Buddy", "src/epsilon/services/ContextDetector.ts", /isDesktopBuddy/);
check("Context detector avoids active typing", "src/epsilon/services/ContextDetector.ts", /snapshot\.keyboardActive/);
check("Privacy sanitizer gates window title sharing", "src/epsilon/services/PrivacyContextSanitizer.ts", /shareWindowTitlesWithAI \? localTitle : null/);
check("Privacy sanitizer redacts local paths", "src/epsilon/services/PrivacyContextSanitizer.ts", /\[local path\]/);
check("Privacy sanitizer redacts email", "src/epsilon/services/PrivacyContextSanitizer.ts", /\[email\]/);
check("Memory adapter uses Phase 8 retrieval", "src/epsilon/services/RelationshipMemoryAdapter.ts", /memory\.retrieveRelevant/);
check("Memory adapter accepts confirmed facts only", "src/epsilon/services/RelationshipMemoryAdapter.ts", /entry\.kind === "fact"/);
check("Memory adapter uses relevance threshold", "src/epsilon/services/RelationshipMemoryAdapter.ts", /item\.score >= 0\.62/);
check("AI generator uses configured provider route", "src/epsilon/services/AIContextGenerator.ts", /hasConfiguredRoute\(\)/);
check("AI generator uses provider execute", "src/epsilon/services/AIContextGenerator.ts", /providers\.execute\(request\)/);
check("AI generator has low token ceiling", "src/epsilon/services/AIContextGenerator.ts", /maxOutputTokens:\s*80/);
check("AI generator allows NO_COMMENT", "src/epsilon/services/AIContextGenerator.ts", /NO_COMMENT/);
check("AI prompt forbids sensitive disclosure", "src/epsilon/services/AIContextGenerator.ts", /Never expose credentials, paths, email addresses, tokens/);
check("Engine resolves local library first", "src/epsilon/services/CompanionEngine.ts", /const localReaction = this\.library\.resolve/);
check("Engine retrieves relationship memory", "src/epsilon/services/CompanionEngine.ts", /relationshipMemoryAdapter\.findRelevantFacts/);
check("Engine invokes AI only through generator", "src/epsilon/services/CompanionEngine.ts", /aiContextGenerator\.generate/);
check("Engine has AI hourly budget", "src/epsilon/services/CompanionEngine.ts", /aiContextMaxPerHour/);
check("Engine has provider failure backoff", "src/epsilon/services/CompanionEngine.ts", /10 \* 60_000/);
check("Engine falls back to grounded memory", "src/epsilon/services/CompanionEngine.ts", /buildMemoryFallbackReaction/);
check("Panel exposes application context reactions", "src/ui/components/CompanionPanel.tsx", /Application context reactions/);
check("Panel exposes AI context wording", "src/ui/components/CompanionPanel.tsx", /AI context wording/);
check("Panel exposes relationship memory", "src/ui/components/CompanionPanel.tsx", /Relationship memory/);
check("Panel exposes explicit title sharing", "src/ui/components/CompanionPanel.tsx", /Share permitted window titles with AI/);
check("Panel avoids unsupported replaceAll", "src/ui/components/CompanionPanel.tsx", source => !source.includes("replaceAll("));
check("Overlay injects MemoryService adapter", "src/ui/pages/DesktopBuddyOverlay.tsx", /new MemoryServiceRelationshipAdapter\(memoryService\)/);
check("Overlay injects provider generator", "src/ui/pages/DesktopBuddyOverlay.tsx", /new ProviderAIContextGenerator\(aiProviderService\)/);
check("Overlay injects intelligence dependencies", "src/ui/pages/DesktopBuddyOverlay.tsx", /new CompanionEngine\(loadCompanionPreferences\(\), \{[\s\S]*aiContextGenerator[\s\S]*relationshipMemoryAdapter[\s\S]*\}\)/);
check("Package has Epsilon 2 validator command", "package.json", /validate:epsilon2/);

console.log(`\nPhase Epsilon Foundation 2 validator: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);

function checkFile(relative) {
  const full = path.join(root, relative);
  if (fs.existsSync(full)) pass(`Found ${relative}`);
  else fail(`Missing ${relative}`);
}

function check(label, relative, matcher) {
  const full = path.join(root, relative);
  if (!fs.existsSync(full)) return fail(`${label}: missing ${relative}`);
  const source = fs.readFileSync(full, "utf8");
  const okay = typeof matcher === "function" ? matcher(source) : matcher.test(source);
  if (okay) pass(label); else fail(label);
}

function pass(label) { passed += 1; console.log(`PASS: ${label}`); }
function fail(label) { failed += 1; console.error(`FAIL: ${label}`); }
