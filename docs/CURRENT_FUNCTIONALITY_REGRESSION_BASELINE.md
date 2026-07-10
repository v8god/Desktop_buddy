# Desktop Buddy — Current Functionality Regression Baseline

This document is the preservation contract for every future phase. New work must extend these systems rather than silently disabling or replacing them.

## Character and overlay

- Transparent tray-only desktop overlay with no ordinary taskbar window.
- Live2D character remains draggable and its saved desktop position is restored.
- Character click opens the radial interaction menu and produces the curious click reaction.
- Right-click, double-click, and diagnostics remain available.
- Pass-through/recovery and reset-to-visible behavior remain available.

## Cursor following

- The model continuously looks toward the global desktop cursor, including over other applications and monitors.
- Head and eye tracking remain active during normal expressions, AI reactions, voice listening/thinking/speaking, typing, and window dragging.
- Tracking stops only when the feature is explicitly disabled or the character runtime is not ready.
- Cursor positions are converted from the normalized tracker contract into PIXI world coordinates before calling `Live2DModel.focus()`.

## Drag, release, throw, and landing

- Holding and moving the character starts the `dragged` state.
- While native window dragging continues, a small repeating wobble/shake remains visible.
- A gentle release plays a short settling shake and returns to neutral.
- A fast release is classified as a throw and keeps the existing `thrown` followed by `dropped`/landing sequence.
- Root transforms reset after completion or interruption.

## Existing animation systems that must remain

- Idle neutral, cursor look, curious click, notification scare/pop, typing, thinking, focused, speaking, sleep, wake-up, low battery, friend online, drag, throw, landing, task waiting, task completion, failure, and explicitly requested celebration.
- Ordinary conversational AI replies do not use task-completion celebration.
- Typing animation and keyboard prop retain visual priority while voice/mouth animation continues.
- AI reactions use approved character states and do not gain arbitrary Live2D parameter access.

## Voice and conversation

- Push-to-talk, continuous conversation, silence recovery, no-speech limit, multilingual input/output, gendered grammar, manual pause/resume/stop/restart, mute, and TTS fallback controls remain.
- Only human-facing reply text reaches the response bubble and TTS. Reaction, memory, task, and JSON envelope metadata never become spoken output.
- Exact local utilities/presets remain local; confirmed memory answers remain local; mixed local/memory/AI questions combine all relevant sources.

## Memory and tasks

- Timestamped conversation memory, structured facts, people, collections, Q&A reuse, correction history, Review candidates, outdated-memory filtering, and task-result memory remain.
- Persistent task states, approvals, parent/subtask relationships, progress, results, failures, retry, cancellation, interruption recovery, and selective celebration remain.

## Provider and agent foundations

- Secure provider/key routing, failover, custom endpoints, health, and credential isolation remain.
- Phase Alpha connector registry, capabilities, scoped secrets, normalized events, health checks, timeout, cancellation, concurrency isolation, and TaskService bridge remain.
- Phase Gamma planning must use those connector boundaries rather than bypassing them.

## Required regression commands

```bat
node .\scripts\validate-personality-voice-ui.mjs
node .\scripts\validate-response-routing.mjs
node .\scripts\validate-phase-alpha.mjs
node .\scripts\validate-cursor-drag-regression.mjs
node .\scripts\validate-phase-gamma.mjs
npm run build
cargo check --manifest-path .\src-tauri\Cargo.toml
```
