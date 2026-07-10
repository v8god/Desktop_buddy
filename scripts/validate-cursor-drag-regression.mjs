import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = process.cwd();
const required = [
  "src/services/desktop-hooks/GlobalCursorTracker.ts",
  "src/services/desktop-hooks/CursorLookMapping.ts",
  "src/characters/live2d/Live2DCharacterRuntime.ts",
  "src/ui/pages/DesktopBuddyOverlay.tsx",
  "src/app/window/DesktopWindowService.ts",
  "src/app/window/WindowDragPhysics.ts",
  "src/animation/runtime/RootMotionPlayer.ts",
  "src/animation/runtime/CharacterAnimationScheduler.ts",
  "src/animation/runtime/DesktopBuddyAnimationEngine.ts",
  "src/animation/config/animationProfiles.ts",
  "SOURCE_SNAPSHOT_MANIFEST.json",
  "docs/CURRENT_FUNCTIONALITY_REGRESSION_BASELINE.md",
];
let failed = false;
function check(condition, message) {
  if (condition) console.log(`PASS  ${message}`);
  else { console.error(`FAIL  ${message}`); failed = true; }
}
function text(path) { return readFileSync(resolve(root, path), "utf8"); }
for (const path of required) check(existsSync(resolve(root, path)), `${path} exists`);

const tracker = text(required[0]);
const mapping = text(required[1]);
const runtime = text(required[2]);
const overlay = text(required[3]);
const windowService = text(required[4]);
const dragPhysics = text(required[5]);
const rootMotion = text(required[6]);
const scheduler = text(required[7]);
const engine = text(required[8]);
const profiles = text(required[9]);

check(tracker.includes("cursorPosition()") && tracker.includes("onMoved"), "desktop-wide cursor tracking remains wired");
check(mapping.includes("normalizedCursorTargetToWorld") && mapping.includes("(1 - y)"), "normalized cursor target converts to PIXI world space");
check(runtime.includes("this.model.focus(world.x, world.y, true)"), "Live2D public world-space focus API is used");
check(!runtime.includes("focusController?.focus(clampedX, clampedY"), "near-zero direct focus-controller regression is removed");
check(overlay.includes("cursorTracker.setEnabled(ready && preferences.cursorTrackingEnabled)"), "authored animations no longer disable cursor following");
check(!overlay.includes("authoredAnimationIsRunning"), "old animation-wide cursor pause is removed");
check(profiles.includes("rootMotionLoopMs: 720") && profiles.includes("drag_release"), "continuous drag wobble and release shake profiles exist");
check(rootMotion.includes("async playLoop") && scheduler.includes("request.rootMotionLoopMs"), "duration-less drag root motion actually loops");
check(engine.includes('this.enqueueState("drag_release"') && engine.includes('this.enqueueState("thrown"') && engine.includes('this.enqueueState("dropped"'), "release, throw, and landing paths are preserved");
check(windowService.includes("analyzeDragMovement") && dragPhysics.includes("gravityEnabled"), "native drag lifecycle classifies gentle drop versus fast throw");
check(overlay.includes("outcome.gravityEnabled"), "overlay sends measured drag outcome to the animation engine");

try {
  const manifest = JSON.parse(text("SOURCE_SNAPSHOT_MANIFEST.json"));
  const previousSrc = manifest.files.filter(entry => entry.path.startsWith("src/")).map(entry => entry.path);
  const missing = previousSrc.filter(path => !existsSync(resolve(root, path)));
  check(missing.length === 0, `all ${previousSrc.length} previously captured source files remain present`);
} catch (caught) {
  check(false, `source continuity manifest parses: ${caught instanceof Error ? caught.message : String(caught)}`);
}

if (!failed) {
  const directory = mkdtempSync(join(tmpdir(), "desktop-buddy-cursor-drag-"));
  try {
    const localTsc = join(root, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
    const tscCommand = existsSync(localTsc) ? localTsc : "tsc";
    execFileSync(tscCommand, [
      "--outDir", directory,
      "--rootDir", "src",
      "--target", "ES2020",
      "--module", "commonjs",
      "--moduleResolution", "node",
      "--strict",
      "--skipLibCheck",
      "src/services/desktop-hooks/CursorLookMapping.ts",
      "src/app/window/WindowDragPhysics.ts",
    ], { cwd: root, stdio: "pipe", shell: process.platform === "win32" });
    const require = createRequire(import.meta.url);
    const cursor = require(join(directory, "services", "desktop-hooks", "CursorLookMapping.js"));
    const drag = require(join(directory, "app", "window", "WindowDragPhysics.js"));
    check(JSON.stringify(cursor.normalizedCursorTargetToWorld(0, 0, 520, 720)) === JSON.stringify({ x: 260, y: 360 }), "cursor centre maps to viewport centre");
    check(JSON.stringify(cursor.normalizedCursorTargetToWorld(1, 1, 520, 720)) === JSON.stringify({ x: 520, y: 0 }), "top-right cursor target maps correctly");
    check(drag.analyzeDragMovement([{ x: 0, y: 0, at: 0 }, { x: 80, y: 0, at: 500 }]).gravityEnabled === false, "gentle drag release does not become a throw");
    check(drag.analyzeDragMovement([{ x: 0, y: 0, at: 0 }, { x: 120, y: 0, at: 80 }]).gravityEnabled === true, "fast drag release triggers throw/landing path");
  } catch (caught) {
    const detail = caught instanceof Error && "stderr" in caught && caught.stderr
      ? String(caught.stderr)
      : caught instanceof Error ? caught.message : String(caught);
    console.error(`FAIL  cursor/drag runtime validation: ${detail.trim()}`);
    failed = true;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (failed) process.exit(1);
console.log("\nCursor-follow and drag-animation regression validation passed.");
