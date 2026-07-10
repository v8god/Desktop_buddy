# Response Routing Hotfix — Install and Test

## Install

Close Desktop Buddy and stop `npm run tauri dev`.

Extract the hotfix directly into:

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
node .\scripts\validate-response-routing.mjs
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

## Acceptance tests

### Clean provider response

Ask a normal AI question.

Expected: only the human-facing reply appears and is spoken. No JSON keys, braces, reaction objects, memory objects, or task objects are visible.

### Expression filtering

Ask for anger, sarcasm, a smile, or another expression.

Expected: the character performs the approved expression. The spoken reply does not say `angry`, `expression`, `reaction`, `motionStateId`, or a stage direction unless those words are genuinely part of the conversational answer.

### Direct memory without AI usage

Say:

```text
My name is Ester.
```

Then ask:

```text
What is my name?
```

Expected: `Your saved name is Ester.` The source should be local confirmed memory and no provider request task should be created.

### Mixed memory + local utility + AI

Ask:

```text
What is my name, what time is it, and explain why names matter?
```

Expected: one coherent answer containing the confirmed name, verified local time, and AI explanation. Internal JSON must not appear.

### Missing personal memory

Clear or remove the saved name, then ask what your name is.

Expected: Desktop Buddy must not invent a name or confuse the user's name with the character's name.
