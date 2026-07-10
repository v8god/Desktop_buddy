# Cursor Silent Retry + Phase Delta.1 Controls — Install and Test

## Which archive to apply

Use the incremental patch for the existing Desktop Buddy repository. The complete source snapshot is a backup/reference baseline and replaces the whole `src` tree.

## Install

Close Desktop Buddy and stop `npm run tauri dev`.

Extract the incremental patch into:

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
node .\scripts\validate-cursor-runtime-reliability.mjs
```

```bat
node .\scripts\validate-phase-delta.mjs
```

```bat
node .\scripts\validate-phase-delta-controls.mjs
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

Stop at the first failed command.

## Cursor test

1. Move the pointer around the character and across another application.
2. Trigger a Vite hot reload once.
3. Continue moving the pointer.

Expected:

- cursor-follow continues;
- no user-facing retry message appears;
- production builds remain silent;
- development console may show a throttled `console.debug` entry only when a transient failure occurs;
- no `Uncaught (in promise)` cursor error appears.

## Security tab test

1. Click the character and open `Security`.
2. Confirm the emergency state shows Agent execution enabled.
3. Change a safe policy such as `memory-write` from Ask to Deny and reopen the panel.
4. Confirm the choice persists.
5. Confirm `Secret Read` and `Network Unrestricted` remain locked on Deny.

## Permission approval test

1. Press `Test approval`.
2. Confirm one pending request appears for `shell-execute`.
3. Press `Allow for session`.
4. Confirm the pending card disappears and session grants increase.
5. Press `Revoke all session grants`.
6. Run the test again and press Deny.

The test never executes a shell command.

## Emergency-stop test

1. Press `Emergency stop` and confirm the warning.
2. Confirm the panel says Emergency stop active.
3. Close and reopen Desktop Buddy.
4. Confirm it remains active.
5. Press `Reset emergency stop`.

## Audit test

Confirm the audit shows entries for:

- policy change;
- approval required;
- session approval or denial;
- emergency stop;
- reset.

Use Clear audit only after checking those entries.
