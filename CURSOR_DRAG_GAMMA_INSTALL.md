# Cursor/Drag Restoration + Phase Gamma Installation

## Install

Close Desktop Buddy and stop `npm run tauri dev`.

Extract the cumulative patch into:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

Allow matching files to be replaced.

## Validate

Run one command at a time:

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
```

```bat
node .\scripts\validate-personality-voice-ui.mjs
```

```bat
node .\scripts\validate-response-routing.mjs
```

```bat
node .\scripts\validate-phase-alpha.mjs
```

```bat
node .\scripts\validate-cursor-drag-regression.mjs
```

```bat
node .\scripts\validate-phase-gamma.mjs
```

```bat
npm run build
```

```bat
cargo check --manifest-path .\src-tauri\Cargo.toml
```

```bat
npm run tauri dev
```

Stop at the first failed command and preserve the first error.

## Current-phase visual acceptance

### Cursor follow

1. Move the pointer around the overlay.
2. Move it over another application.
3. Move it to each screen corner.
4. Trigger speaking, typing, thinking, happy, angry, and curious states while moving the pointer.
5. Drag the Desktop Buddy window while moving the pointer.

Expected: the head/eyes continue following the global pointer. The Settings toggle remains the only user-controlled way to disable it.

### Drag and release

1. Hold the character and move at least seven pixels.
2. Drag slowly for one or two seconds.
3. Release gently.

Expected: repeating small wobble during drag, then a short settling shake.

4. Drag quickly and release with a fast flick.

Expected: existing throw and landing animation sequence.

5. Confirm the window position persists after restart.

## Phase Gamma acceptance

The validator runs a deterministic two-agent plan:

```text
Research step → Write step
```

Expected:

- capability-based routing;
- research executes before writing;
- parent task and subtasks use TaskService;
- dependency cycles are rejected;
- result status is completed.
