# Provider Retry + Phase Delta Installation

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
node .\scripts\validate-provider-task-retry.mjs
```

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
npm run build
```

```bat
cargo check --manifest-path .\src-tauri\Cargo.toml
```

```bat
npm run tauri dev
```

Stop at the first failing command.

## Provider Retry acceptance test

Use the failed provider card already visible in AI Activity.

1. Click **Retry**.
2. The card should show `queued` only briefly.
3. It should change to `running` and progress through provider-route selection.
4. It should either complete at 100% with a clean regenerated answer, or fail again with a fresh provider/network error.

A repeated network error means Retry is working but the configured provider route is still unavailable. Test the provider from Settings before changing task code again.

New provider tasks persist the original normalized provider request. Older cards without replay metadata reconstruct a safe request from their saved description.

## Phase Delta acceptance test

Run `validate-phase-delta.mjs`.

Expected checks:

- safe analysis capability is allowed;
- shell execution requires approval;
- session grants are scoped;
- unrestricted secret access is denied;
- emergency stop cancels active runs;
- emergency stop blocks new runs;
- reset restores safe execution;
- permission and run events enter the audit log.
