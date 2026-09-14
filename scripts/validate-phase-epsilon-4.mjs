import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
let passed = 0;
const failures = [];

function read(relative) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) throw new Error(`Missing ${relative}`);
  return fs.readFileSync(file, "utf8");
}

function check(label, relative, pattern) {
  try {
    const text = read(relative);
    if (!pattern.test(text)) throw new Error(`marker not found in ${relative}`);
    console.log(`PASS: ${label}`);
    passed += 1;
  } catch (error) {
    failures.push(`${label}: ${error.message}`);
    console.error(`FAIL: ${label}: ${error.message}`);
  }
}

const checks = [
  ["spontaneous event type", "src/epsilon/models/CompanionTypes.ts", /"spontaneous-comment"/],
  ["spontaneous preferences", "src/epsilon/models/CompanionTypes.ts", /spontaneousCommentsEnabled[\s\S]*spontaneousAIEnabled[\s\S]*spontaneousIntervalMinutes[\s\S]*spontaneousStyle/],
  ["expanded safe emotions", "src/epsilon/models/CompanionTypes.ts", /"sad"[\s\S]*"annoyed"[\s\S]*"sarcastic"[\s\S]*"affectionate"/],
  ["screen AI diagnostic status", "src/epsilon/models/CompanionTypes.ts", /CompanionScreenAIStatus/],
  ["spontaneous defaults", "src/epsilon/config/CompanionDefaults.ts", /spontaneousCommentsEnabled:\s*true/],
  ["spontaneous AI opt-in default", "src/epsilon/config/CompanionDefaults.ts", /spontaneousAIEnabled:\s*false/],
  ["preference migration", "src/epsilon/services/CompanionPreferenceStore.ts", /spontaneousStyle:\s*oneOf/],
  ["AI spontaneous generator", "src/epsilon/services/AIContextGenerator.ts", /generateSpontaneous\(/],
  ["AI spontaneous prompt variety", "src/epsilon/services/AIContextGenerator.ts", /harmless-fact[\s\S]*mildly-sarcastic[\s\S]*affectionate/],
  ["AI spontaneous safety boundary", "src/epsilon/services/AIContextGenerator.ts", /non-sexual, non-possessive, and non-exclusive/],
  ["local spontaneous fallback", "src/epsilon/services/AIContextGenerator.ts", /buildLocalSpontaneousReaction/],
  ["local harmless facts", "src/epsilon/services/AIContextGenerator.ts", /octopuses have three hearts/],
  ["spontaneous timer", "src/epsilon/services/CompanionEngine.ts", /resetSpontaneousTimer/],
  ["spontaneous evaluation", "src/epsilon/services/CompanionEngine.ts", /evaluateSpontaneous/],
  ["spontaneous local fallback use", "src/epsilon/services/CompanionEngine.ts", /buildLocalSpontaneousReaction/],
  ["spontaneous AI quota", "src/epsilon/services/CompanionEngine.ts", /canUseSpontaneousAI/],
  ["spontaneous cooldown", "src/epsilon/services/CooldownService.ts", /"spontaneous-comment":\s*4 \* 60_000/],
  ["spontaneous animation", "src/epsilon/services/CompanionReactionBridge.ts", /case "spontaneous-comment"/],
  ["sad voice mapping", "src/epsilon/services/CompanionReactionBridge.ts", /case "sad":[\s\S]*return "sad"/],
  ["sarcastic voice mapping", "src/epsilon/services/CompanionReactionBridge.ts", /case "sarcastic":[\s\S]*return "sarcastic"/],
  ["spontaneous settings UI", "src/ui/components/CompanionPanel.tsx", /Spontaneous conversation/],
  ["manual spontaneous test", "src/ui/components/CompanionPanel.tsx", /Speak a spontaneous line now/],
  ["screen AI status UI", "src/ui/components/CompanionPanel.tsx", /Screen AI status/],
  ["screen AI unavailable diagnostics", "src/epsilon/services/ActiveWindowUnderstandingService.ts", /No enabled text-capable AI provider route is configured/],
  ["screen AI text-only fallback", "src/epsilon/services/ActiveWindowUnderstandingService.ts", /used privacy-filtered text only/],
  ["long accessible text chunking", "src/epsilon/services/ActiveWindowUnderstandingService.ts", /offset \+= 320/],
  ["UI Automation TextPattern", "src-tauri/src/epsilon.rs", /TextPattern\]::Pattern/],
  ["UI Automation document range", "src-tauri/src/epsilon.rs", /DocumentRange\.GetText\(1800\)/],
  ["UI Automation legacy fallback", "src-tauri/src/epsilon.rs", /LegacyIAccessiblePattern/],
  ["UI Automation root included", "src-tauri/src/epsilon.rs", /elements\.Add\(\$root\)/],
  ["password fields still excluded", "src-tauri/src/epsilon.rs", /Current\.IsPassword/],
  ["epsilon4 npm validator", "package.json", /validate:epsilon4/],
];

for (const [label, relative, pattern] of checks) check(label, relative, pattern);

const invalidRegexFiles = [];
for (const relative of walk(path.join(root, "src"))) {
  if (!/\.tsx?$/u.test(relative)) continue;
  const text = fs.readFileSync(relative, "utf8");
  if (text.includes('[\\s\\"\'')) invalidRegexFiles.push(path.relative(root, relative));
}
if (invalidRegexFiles.length === 0) {
  console.log("PASS: no invalid Unicode quote escape regression");
  passed += 1;
} else {
  failures.push(`invalid Unicode quote escapes: ${invalidRegexFiles.join(", ")}`);
}

console.log(`\nEpsilon Foundation 4: ${passed}/${checks.length + 1} checks passed.`);
if (failures.length > 0) {
  console.error("\nFailures:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

function* walk(directory) {
  if (!fs.existsSync(directory)) return;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* walk(file);
    else yield file;
  }
}
