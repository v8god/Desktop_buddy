# Phase 8 Complete — Install and Acceptance Guide

## Install

1. Close Desktop Buddy.
2. Stop the current `npm run tauri dev` process.
3. Back up or commit the project.
4. Extract the cumulative patch directly into:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

Allow `src`, `src-tauri`, `scripts`, `docs` and `voice-engine` to merge and replace matching patch files.

## Verify files

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
```

```bat
dir .\src\ai\reactions\CharacterReactionPolicy.ts
dir .\src\ai\reactions\CharacterExpressionCommand.ts
dir .\src\ai\conversation\HybridConversationResolver.ts
dir .\src\memory\intelligence\MemoryTaxonomy.ts
dir .\scripts\validate-phase-8-complete.mjs
```

## Run validators

Run each command separately and stop at the first failure:

```bat
node .\scripts\validate-phase-beta.mjs
```

```bat
node .\scripts\validate-phase-beta-1.mjs
```

```bat
node .\scripts\validate-phase-beta-2.mjs
```

```bat
node .\scripts\validate-phase-beta-3.mjs
```

```bat
node .\scripts\validate-phase-beta-4.mjs
```

```bat
node .\scripts\validate-phase-beta-5-phase-8.mjs
```

```bat
node .\scripts\validate-phase-8-complete.mjs
```

## Build

```bat
npm run build
```

The patch contains no `replaceAll()` calls, so it remains compatible with the project’s current TypeScript target.

```bat
cargo check --manifest-path .\src-tauri\Cargo.toml
```

```bat
cargo test --manifest-path .\src-tauri\Cargo.toml ai_provider
```

```bat
npm run tauri dev
```

## Acceptance tests

### 1. Exact fallback versus mixed routing

Ask:

```text
I love you.
```

Expected: local preset response.

Ask:

```text
I love you, but explain recursion simply.
```

Expected: one coherent AI response that acknowledges the social cue and answers the technical request.

Ask:

```text
What time is it?
```

Expected: local computer time.

Ask:

```text
What time is it, and why do time zones exist?
```

Expected: current local time and an AI explanation in one reply.

### 2. Direct expressions

Test:

```text
Show an angry expression.
Look sarcastic.
Be condescending.
Smile.
Return to neutral.
```

Expected: the approved model expression/motion, matching response wording and restrained voice modulation.

### 3. Natural AI reactions

Try an amusing statement, sad topic, frightening topic and mildly irritating remark.

Expected:

- reaction matches the response;
- strong moods are not used without reason;
- repeated identical motions are cooled down;
- ordinary replies never trigger the completion jump;
- typing remains visible while speech/mouth activity continues.

### 4. Memory classification

Say:

```text
I would like to watch Naruto.
I would love to watch Bleach.
```

Then ask:

```text
Which anime have I said I want to watch?
```

Expected: Naruto and Bleach appear as separate ordered Anime records.

Open Memory and verify:

- classification path;
- Edit text;
- Classify;
- Mark outdated;
- Review for uncertain classifications.

### 5. Stable answer memory

Ask a stable project question twice.

Expected: the verified stored answer may be reused. Current/time-sensitive questions must not use stale answer reuse.

### 6. Celebration policy

Ask an ordinary AI question.

Expected: no jump/celebration.

Open Tasks and run `Success test`.

Expected: the test task completes and celebrates because it explicitly opted into completion celebration.

Run `Failure test`.

Expected: failure reaction, classified error and Retry control; no success celebration.

### 7. Task monitor

Run Success, Approval and Failure tests. Verify:

- progress;
- activity timeline;
- Approve/Reject;
- Pause/Resume where available;
- Retry;
- persistence after restart;
- non-conversation task result stored as a memory summary.

## Editable source locations

Female factory personality:

```text
src\config\personalities\female.default.json
```

Male factory personality:

```text
src\config\personalities\male.default.json
```

Fallback replies and greetings:

```text
src\config\ConversationPresets.ts
```

Local clock/date/time-zone utilities:

```text
src\ai\agents\LocalUtilityResponder.ts
```
