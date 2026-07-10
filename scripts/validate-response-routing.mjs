import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = process.cwd();
const required = [
  "src/ai/models/AIConversationEnvelope.ts",
  "src/ai/agents/RoutedProviderVoiceAgent.ts",
  "src/services/voice-manager/SpeechTextSanitizer.ts",
  "src/memory/services/MemoryService.ts",
  "src/memory/agents/MemoryAwareVoiceAgent.ts",
];

let failed = false;
function check(condition, message) {
  if (condition) console.log(`PASS  ${message}`);
  else { console.error(`FAIL  ${message}`); failed = true; }
}
function text(path) { return readFileSync(resolve(root, path), "utf8"); }

for (const path of required) check(existsSync(resolve(root, path)), `${path} exists`);

const envelope = text(required[0]);
const routed = text(required[1]);
const sanitizer = text(required[2]);
const memory = text(required[3]);
const memoryAgent = text(required[4]);

check(envelope.includes("extractStringField") && envelope.includes("recoveredFromMalformedEnvelope"), "malformed provider envelopes recover the reply field");
check(envelope.includes("never speak the raw structure") || envelope.includes("never returned as the visible reply"), "known envelope JSON cannot become visible text");
check(envelope.includes("Never write expressions") && envelope.includes("reaction"), "expression metadata is separated from the spoken reply contract");
check(sanitizer.includes("extractKnownEnvelopeReply"), "UI/TTS has a final structured-response safety boundary");
check(sanitizer.includes("stripExpressionCues"), "stage directions are removed before display and speech");
check(memory.includes("resolveDirectQuestion") && memory.includes("local-confirmed-memory"), "confirmed personal memory can answer without an AI request");
check(memoryAgent.includes("directMemory?.standalone") && memoryAgent.includes("directMemory?.evidence"), "memory-only and mixed memory/AI routing are distinct");
check(routed.includes("local utility, confirmed memory, social preset") && routed.includes("Never reinterpret the user's saved name as your own name"), "provider combines sources without confusing user identity");
check(!/replaceAll\(/u.test([envelope, routed, sanitizer, memory, memoryAgent].join("\n")), "hotfix remains compatible with the current TypeScript target");

if (!failed) {
  const directory = mkdtempSync(join(tmpdir(), "desktop-buddy-response-boundary-"));
  try {
    const localTsc = join(root, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
    const tscCommand = existsSync(localTsc) ? localTsc : "tsc";
    execFileSync(tscCommand, [
      "--outDir", directory,
      "--rootDir", "src",
      "--target", "ES2020",
      "--lib", "ES2020,DOM",
      "--module", "commonjs",
      "--moduleResolution", "node",
      "--strict",
      "--skipLibCheck",
      "src/services/voice-manager/VoiceConversationTypes.ts",
      "src/services/voice-manager/SpeechTextSanitizer.ts",
      "src/ai/models/AIConversationEnvelope.ts",
    ], { cwd: root, stdio: "pipe", shell: process.platform === "win32" });

    const require = createRequire(import.meta.url);
    const parsedModule = require(join(directory, "ai", "models", "AIConversationEnvelope.js"));
    const sanitizerModule = require(join(directory, "services", "voice-manager", "SpeechTextSanitizer.js"));
    const malformed = '{"reply":"Your saved name is Ester.","reaction":{"mood":"focused","intensity":0.2,"expressionId":"focused","motionStateId":"focused"},"memoryProposals":[{"content":"The user name is Ester"}';
    const parsed = parsedModule.parseAIConversationEnvelope(malformed);
    check(parsed.reply === "Your saved name is Ester.", "malformed JSON recovers clean human-facing reply");
    check(!parsed.reply.includes("reaction") && !parsed.reply.includes("memoryProposals"), "internal fields do not leak into recovered reply");
    check(sanitizerModule.sanitizeAssistantText('{"reply":"Normal answer.","reaction":{"mood":"neutral"},"memoryProposals":[],"taskIntent":null}') === "Normal answer.", "final sanitizer extracts reply from leaked envelope");
    check(sanitizerModule.sanitizeAssistantText("*smiles* Hello.") === "Hello.", "spoken stage direction is filtered");
    check(sanitizerModule.sanitizeAssistantText("[angry] That was not clever.") === "That was not clever.", "bracketed expression is filtered");
  } catch (caught) {
    const detail = caught instanceof Error && "stderr" in caught && caught.stderr
      ? String(caught.stderr)
      : caught instanceof Error ? caught.message : String(caught);
    console.error(`FAIL  response-boundary runtime validation: ${detail.trim()}`);
    failed = true;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (failed) process.exit(1);
console.log("\nResponse routing and structured-output boundary validation passed.");
