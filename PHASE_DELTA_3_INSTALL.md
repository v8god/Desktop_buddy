# Phase Delta.3 — Installation and Acceptance Guide

## Install

Close Desktop Buddy and stop `npm run tauri dev`.

Extract the cumulative Delta.3 patch into:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

Allow matching frontend and `src-tauri` files to be replaced. The patch preserves the existing provider, memory, task, voice, tray and animation commands while adding the native security module.

## Verify files

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
```

```bat
dir .\src-tauri\src\security.rs
dir .\src\security\services\NativeSecurityBridge.ts
dir .\scripts\validate-phase-delta-3.mjs
```

## Validate

Run one command at a time and stop at the first error:

```bat
node .\scripts\validate-phase-alpha.mjs
```

```bat
node .\scripts\validate-phase-gamma.mjs
```

```bat
node .\scripts\validate-phase-delta.mjs
```

```bat
node .\scripts\validate-phase-delta-controls.mjs
```

```bat
node .\scripts\validate-phase-delta-2.mjs
```

```bat
node .\scripts\validate-phase-delta-3.mjs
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

The first Rust build may take longer because the native folder-dialog dependency is new.

## In-app acceptance tests

### A. Native audit persistence

1. Open Security.
2. Change a harmless capability policy and restore it.
3. Run Injection Guard and Sandbox Boundary tests.
4. Close and restart Desktop Buddy.

Expected: earlier audit records remain visible and ordered.

### B. Folder scope

1. Press **Pick folder scope**.
2. Select the Desktop Buddy project folder.

Expected: the selected canonical folder appears as the approved folder test result. Cancelling the dialog changes nothing.

### C. Domain normalization

1. Press **Normalize domain**.
2. Enter `https://docs.example.com:443/path`.

Expected:

```text
docs.example.com
```

Invalid values are rejected with a clear message.

### D. Native restricted process

1. Press **Test native process**.
2. Select the Desktop Buddy project folder when prompted.

Expected: `node.exe --version` runs without a shell and the result shows `completed` with a Node version. The Security audit records process start and finish.

If Node is not available through PATH, the test fails safely and records the failure. It must not remain running indefinitely.

### E. Task-bound approval

1. Press **Test scoped approval**.
2. Press **Allow for task**.
3. Press **Test scoped approval** again.

Expected: the same test run is authorized, finishes without executing a command, and its task-bound grant is removed. Pressing the test once more requires approval again.

### F. Approval expiry and isolation

Create a scoped approval and inspect its expiry. A task grant must show its run ID. It must not authorize another run or agent.

### G. Global emergency stop

1. Focus another application.
2. Press `Ctrl+Shift+F12`.
3. Return to Desktop Buddy.

Expected: Security shows Emergency Stop Active. Restart Desktop Buddy; it remains active. Reset it from Security or the tray.

### H. Tray emergency controls

Right-click the tray icon and test Emergency Stop and Reset Emergency Stop. Expected: the Security panel updates and both actions appear in the persistent audit.

### I. Content provenance

Run **Test injection guard**. Expected: the result is marked high/critical risk, treated as external untrusted data, and the audit contains provenance and detected signals.

## Pass criteria

Delta.3 passes when:

- all validators pass;
- `npm run build` passes;
- `cargo check` passes;
- audit survives restart;
- native folder/domain tests work;
- the native process test completes or fails safely;
- task approval does not leak between runs;
- global and tray emergency stop work outside the focused WebView;
- no existing voice, animation, memory, task, provider or cursor behavior regresses.
