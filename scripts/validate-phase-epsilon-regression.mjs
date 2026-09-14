import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const requirements = {
  "src/ui/pages/DesktopBuddyOverlay.tsx": [
    "GlobalCursorTracker",
    "GlobalKeyboardActivityMonitor",
    "SystemIdleMonitor",
    "VoiceConversationController",
    "MemoryService",
    "TaskService",
    "PersonalityService",
    "createAgentSystem",
    'animationEngine.emit("user:typing-started"',
    'animationEngine.emit("voice:speaking-started"',
    "cursorTracker.setEnabled",
    "windowService.initialize",
  ],
  "src/ui/components/CharacterRadialMenu.tsx": [
    'id: "talk"', 'id: "voice"', 'id: "settings"', 'id: "personality"',
    'id: "security"', 'id: "tasks"', 'id: "memory"',
  ],
  "src-tauri/src/lib.rs": [
    "get_system_idle_ms",
    "get_keyboard_activity_snapshot_v2",
    "poll_global_keyboard_activity",
    "security_process_start",
    "memory_initialize",
    "task_initialize",
    "ai_provider_initialize",
    "set_skip_taskbar(true)",
  ],
};

let failed = false;
for (const [relative, tokens] of Object.entries(requirements)) {
  const file = path.join(process.cwd(), relative);
  if (!fs.existsSync(file)) {
    console.error(`FAIL  missing protected baseline file: ${relative}`);
    failed = true;
    continue;
  }
  const source = fs.readFileSync(file, "utf8");
  for (const token of tokens) {
    const passed = source.includes(token);
    console.log(`${passed ? "PASS" : "FAIL"}  ${relative}: ${token}`);
    if (!passed) failed = true;
  }
}

if (failed) {
  console.error("\nProtected baseline regression validator failed.");
  process.exit(1);
}
console.log("\nProtected baseline regression validator passed.");
