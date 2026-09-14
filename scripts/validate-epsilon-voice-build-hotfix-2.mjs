import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const projectRoot = process.cwd();
const relative = "src/services/voice-manager/VoiceConversationController.ts";
const file = path.join(projectRoot, relative);
if (!fs.existsSync(file)) {
  console.error(`FAIL: Missing ${relative}`);
  process.exit(1);
}
const source = fs.readFileSync(file, "utf8");
const oldLine = 'return serial === this.operation && this.snapshot.phase !== "error";';
const newLine = 'return serial === this.operation && this.getSnapshot().phase !== "error";';
let failed = false;
if (source.includes(oldLine)) {
  console.error("FAIL: The TypeScript-narrowed snapshot comparison is still present.");
  failed = true;
} else {
  console.log("PASS: Old narrowed comparison removed.");
}
if (source.includes(newLine)) {
  console.log("PASS: Fresh snapshot phase check is present.");
} else {
  console.error("FAIL: Expected fresh snapshot phase check is missing.");
  failed = true;
}
process.exit(failed ? 1 : 0);
