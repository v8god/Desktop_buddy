# Phase Epsilon Foundation 2 testing

## Scope

Foundation 2 implements the privacy-gated application-context path, optional low-budget AI wording, and optional confirmed Phase 8 relationship-memory retrieval. It does not claim OS-wide notification capture or real download-folder observation yet.

## Command Prompt validation

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
node scripts\validate-phase-epsilon-2.mjs
node scripts\validate-phase-epsilon-2-regression.mjs
node scripts\validate-phase-epsilon-1.mjs
node scripts\validate-phase-epsilon-regression.mjs
npm run build
cargo check --manifest-path src-tauri\Cargo.toml
npm run tauri dev
```

## Manual test A — settings migration

Open Companion. Confirm the existing settings remain and the new Context intelligence section contains:

- Application context reactions
- Application context delay
- AI context wording
- Max AI comments/hour
- Relationship memory
- Share permitted window titles with AI

Restart the application and confirm the values remain saved.

## Manual test B — local privacy behavior

1. Enable Companion Mode and application-context reactions.
2. Keep privacy at Application name only.
3. Set application delay to 1 minute.
4. Keep AI and relationship memory off.
5. Remain in VS Code or a browser for more than one minute without typing continuously.

Expected: the engine detects the eligible context but stays quiet with a clear suppression reason because neither AI nor relevant relationship memory is enabled. No window title is captured.

## Manual test C — AI context

1. Ensure an AI provider route is already configured in the existing AI Providers settings.
2. Enable AI context wording.
3. Set Max AI comments/hour to 1 or 2.
4. Keep Share permitted window titles with AI off.
5. Press the application context test button.

Expected: one short Companion remark is generated and queued behind user/model speech. The title is not sent. The AI counter increases only when a remark is actually generated.

If no provider route exists, the app should remain stable and show `No configured AI provider route is available.`

## Manual test D — explicit title sharing

1. Select Allow window titles locally.
2. Enable Observe window titles.
3. Keep Share permitted window titles with AI off and press application context.
4. Then enable Share permitted window titles with AI and test again.

Expected: local UI can show the title in both cases, but provider context receives it only in step 4. Titles containing secret-like words are discarded; local paths, email addresses and long numbers are redacted.

## Manual test E — relationship memory

1. In Memory, add a harmless confirmed fact related to coding or the current application, for example: `I often forget to save before running my project.`
2. Enable Relationship memory.
3. Keep AI off for the first test.
4. Open VS Code, or press application context while VS Code is active.

Expected: only a sufficiently relevant confirmed fact can produce a memory-sourced line. Unrelated facts should not be used. Memory candidates and conversation turns are excluded.

Then enable AI context. Expected: relevant confirmed memory may be supplied as evidence to the context generator, while unrelated memory remains excluded.

## Manual test F — cooldown and priority

- Start a normal Talk response, then trigger application context. Companion speech must wait.
- Trigger application context repeatedly. Normal cooldowns and hourly limits must prevent repeated comments.
- Begin typing. Low-priority application-context events should wait or be suppressed.
- Set AI max/hour to 0. No AI request should be made.

## Regression

Recheck Talk, voice mute, typing animation, cursor tracking, dragging/throwing, tray-only behavior, Memory, Tasks, AI Activity, Security, Personality and Settings.
