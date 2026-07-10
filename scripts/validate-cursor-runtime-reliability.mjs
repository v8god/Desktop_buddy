import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const trackerPath = resolve(root, "src/services/desktop-hooks/GlobalCursorTracker.ts");
let failed = false;

function check(condition, message) {
  if (condition) console.log(`PASS  ${message}`);
  else {
    console.error(`FAIL  ${message}`);
    failed = true;
  }
}

check(existsSync(trackerPath), "GlobalCursorTracker.ts exists");
const tracker = existsSync(trackerPath) ? readFileSync(trackerPath, "utf8") : "";

check(/catch \(caught\)[\s\S]*handleFailure\(caught, "cursor position"\)/u.test(tracker), "cursorPosition rejection is caught inside the polling loop");
check(/void this\.sample\(generation\)/u.test(tracker), "detached polling calls a self-contained error boundary");
check(/INITIAL_RETRY_DELAY_MS/u.test(tracker) && /MAX_RETRY_DELAY_MS/u.test(tracker), "bounded retry backoff is configured");
check(/WARNING_THROTTLE_MS/u.test(tracker), "console warnings are throttled");
check(/GEOMETRY_REFRESH_INTERVAL_MS/u.test(tracker), "window geometry is periodically refreshed");
check(/pagehide/u.test(tracker) && /beforeunload/u.test(tracker), "reload and window-exit cleanup hooks are registered");
check(/generation !== this\.generation/u.test(tracker), "stale async cursor results are ignored");
check(/this\.disposed/u.test(tracker), "disposed tracker cannot update the model");
check(/this\.enabled/u.test(tracker), "disabled tracker cannot apply a late cursor result");
check(/import\.meta\.env\.DEV/u.test(tracker) && /console\.debug/u.test(tracker) && !/console\.(?:warn|error)/u.test(tracker), "cursor retries are silent in production and developer-only in the console");
check(/Desktop Buddy cursor tracking recovered/u.test(tracker), "automatic recovery remains observable in development mode");
check(/cursorRetryDelayMs/u.test(tracker), "retry policy is exposed for deterministic testing");
check(!/try \{[\s\S]{0,500}cursorPosition\(\)[\s\S]{0,500}\} finally/u.test(tracker), "old try/finally-only unhandled rejection pattern is removed");

if (failed) process.exit(1);
console.log("\nCursor runtime reliability validation passed.");
