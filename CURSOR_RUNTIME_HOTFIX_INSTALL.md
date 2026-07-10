# Cursor Runtime Reliability Hotfix — Install and Test

## Install

Close Desktop Buddy and stop `npm run tauri dev`.

Extract the hotfix into:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

Replace matching files.

## Validate

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
```

```bat
node .\scripts\validate-cursor-runtime-reliability.mjs
```

Expected:

```text
Cursor runtime reliability validation passed.
```

Then run:

```bat
npm run build
```

```bat
cargo check --manifest-path .\src-tauri\Cargo.toml
```

```bat
npm run tauri dev
```

## Acceptance test

1. Move the cursor around the model and across other applications.
2. Confirm the head and eyes continue following it.
3. Disable and re-enable **Follow desktop cursor**.
4. Resize or move the overlay.
5. Trigger one Tauri hot reload by saving a source file during `tauri dev`.
6. Continue moving the cursor afterward.

Pass conditions:

- no `Uncaught (in promise) ... failed to get cursor position`;
- cursor-follow resumes automatically after a transient failure;
- repeated native failures do not flood the console;
- the model does not jump because of a stale callback;
- one callback-id warning during hot reload is acceptable.
