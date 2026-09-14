# Phase Epsilon Foundation 1 — CMD installation and testing

## 1. Apply the patch from Command Prompt

Extract the patch ZIP. Open Command Prompt in the extracted folder and run:

```bat
apply-phase-epsilon-foundation-1.cmd "E:\claude_tomb_Buddy\desktop-buddy"
```

Replace the path when your project is elsewhere. The installer creates a timestamped backup under:

```text
<project>\.phase-epsilon-backup\
```

It stops when a required source anchor is missing rather than guessing.

## 2. Validate from Command Prompt

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
node scripts\validate-phase-epsilon-1.mjs
node scripts\validate-phase-epsilon-regression.mjs
npm run build
cargo check --manifest-path src-tauri\Cargo.toml
```

All four commands must succeed before manual testing.

## 3. Run the app from Command Prompt

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
npm install
npm run tauri dev
```

The local XTTS voice server is not required for Foundation 1 because proactive local speech is not enabled in this increment.

## 4. Manual test checklist

1. Click the character and verify that the existing radial controls are still present plus a new **Companion** control.
2. Open Companion and enable Companion Mode.
3. Change frequency, idle timer, hourly cap, relationship style, levels, random-animation interval, privacy, silent hours and sleep mode. Restart the app and verify the values persist.
4. With privacy set to **Application name only**, switch between VS Code, Chrome and File Explorer. Verify the application/type changes but the window title remains `not captured`.
5. Select **Allow window titles** and enable the window-title toggle. Verify a title appears. Return to app-only and verify the title is cleared.
6. Verify battery percentage/charging and Wi-Fi state where the device exposes them.
7. Press the Epsilon test buttons. Each should produce a supported animation; comment reactions should show a toast and silent reactions should not speak.
8. Set Max comments/hour to 1. Trigger two different comment events. The second should report an hourly-limit suppression unless it is a forced test event. For real-event cooldown testing, use actual battery/network transitions.
9. Enable Silent hours with a range that includes the current time. Real spontaneous reactions should be suppressed. Test buttons deliberately bypass cooldowns so the UI can still be validated.
10. Enable Sleep mode. Real spontaneous reactions should stop.
11. Type normally and verify the old keyboard prop/motion still starts and stops.
12. Verify cursor head/eye following, drag/throw, click reaction, voice, memory, personality, security and AI Activity remain available.
13. Press F2 and run the existing diagnostic buttons.

## Expected limitations in Foundation 1
- Native foreground/battery/Wi-Fi collection is implemented for Windows. Other platforms return an empty native snapshot.
- OS-wide notification history and download observation are not included yet.
- Local comments use the existing toast and animation path; they are not spoken yet.
- AI contextual wording and Phase 8 relationship-memory wording are intentionally disabled until their privacy/token/relevance bridges are implemented.
