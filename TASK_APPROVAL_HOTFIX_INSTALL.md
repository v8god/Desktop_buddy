# Task Approval Simulation Hotfix

## What it fixes

The Approval test previously stopped after the user clicked Approve. It changed from `waiting-for-user` to `queued`, but no simulation executor resumed it. If Desktop Buddy was then closed, normal restart recovery marked that queued task as `interrupted`.

The hotfix makes the approval simulation continue through running progress to 100% completion. It also allows an approval simulation that became interrupted after restart to continue when Retry is pressed.

The Failure test is intentionally supposed to end as failed with `Failure Type: Dependency` and the message `This is an intentional Phase 8 test failure.`

## Install

Extract the ZIP into:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

Replace the matching file, then run:

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
node .\scripts\validate-task-approval-continuation.mjs
npm run build
npm run tauri dev
```

## Expected Approval test

1. Click Approval test.
2. Wait for 45% / Waiting for user approval.
3. Click Approve.
4. It should show queued only briefly.
5. It should continue as running around 55%, 68%, 82%, and 94%.
6. It should finish at 100% with `Approved simulation completed`.

No restart should be necessary.

If the old test is already marked `interrupted`, click Retry after applying the hotfix. It should continue from the approval stage and complete.
