# Phase Delta.2 — Install and Direct Test Guide

## Install

Close Desktop Buddy and stop `npm run tauri dev`.

Extract the incremental patch into:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

Replace matching files.

## Validate

Run one command at a time:

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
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
npm run build
```

```bat
cargo check --manifest-path .\src-tauri\Cargo.toml
```

```bat
npm run tauri dev
```

## Direct in-app test

Open **Security** from the radial menu.

### Current Delta controls

1. Confirm `Agent execution enabled`.
2. Change `memory-write` to Deny, restart, and confirm it remains Deny.
3. Confirm `secret-read` and `network-unrestricted` remain locked on Deny.
4. Press Test scoped approval.
5. Confirm the request shows `shell-execute` and scope `command: node --version`.
6. Test Allow once, Allow for session, and Deny separately.
7. Press Emergency stop, restart, confirm it remains engaged, then reset it.
8. Confirm the audit contains every decision.

### Delta.2 tests

- **Run safe agent** → completed result and agent-run audit; no computer control.
- **Test injection guard** → high/critical risk and detected signal names.
- **Test sandbox boundary** → safe request allowed, unsafe request blocked, nothing executed.
- **Allow once** → one temporary grant appears, then is consumed by the next matching retry.
- **Allow for session** → grant remains until revoked or app restart.
- `Ctrl+Shift+F12` while the WebView is focused → emergency stop engages.
