# Task Retry/Resume Executor Hotfix

## Problem fixed

Older task controls sometimes changed a persistent task to `queued` but did not attach a live simulator/executor. This was most visible after restart:

```text
interrupted → Retry → queued forever
```

The same defect could affect:

- Approval after restart;
- Retry on the intentional Failure test;
- Resume after pausing a simulation;
- legacy simulation tasks whose older metadata did not contain the new `simulationKind` field.

## New behaviour

Retry, Approve, and Resume now do two separate things:

1. persist the correct queued state;
2. start and await the matching simulation executor.

The executor reads a fresh task snapshot before every progress transition instead of relying on a potentially stale React snapshot.

Legacy tasks are recognised using their stable source, agent, and title fields when old metadata is incomplete.

## Install

Extract the hotfix into:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

Replace matching files, then run:

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
node .\scripts\validate-task-retry-executor.mjs
npm run build
npm run tauri dev
```

## Test an existing interrupted Approval card

1. Open AI Activity.
2. Find `Approval request test` with status `interrupted`.
3. Click Retry.

Expected:

```text
queued briefly at 45%
running at 55%
68%
82%
94%
completed at 100%
```

While the action is running, the card displays:

```text
Action accepted; executor is running…
```

## Test Failure Retry

1. Run Failure test.
2. Wait for the intentional dependency failure.
3. Click Retry.

Expected: it actually reruns through progress and intentionally fails again at 85%. It must not remain queued.

## Test Pause/Resume

1. Run Success test.
2. Pause while it is running.
3. Press Resume.

Expected: the executor restarts from the saved progress and reaches completed/100%.
