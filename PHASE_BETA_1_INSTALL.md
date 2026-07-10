# Desktop Buddy Phase Beta.1 — Install and Review

This cumulative patch includes Phase 7 through Phase Beta plus the Beta.1 conversation, memory and voice corrections.

## Apply the patch

Close Desktop Buddy and any running `npm run tauri dev` process. Back up or commit the project, then extract the ZIP directly into:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

Allow `src`, `src-tauri`, `docs`, `scripts` and `voice-engine` to merge with the existing folders.

## Commands

Open Command Prompt and run each command separately:

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
```

Verify the corrective files:

```bat
dir .\src\ai\agents\LocalUtilityResponder.ts
dir .\src\services\voice-manager\ConversationPresetLibrary.ts
dir .\src\services\voice-manager\EdgeTtsSynthesisService.ts
dir .\scripts\validate-phase-beta-1.mjs
```

Install Edge TTS into the existing voice-engine environment:

```bat
.\voice-engine\.venv\Scripts\python.exe -m pip install --upgrade edge-tts
```

If that Python path does not exist, do not create a random second environment yet. Preserve the error and verify where the existing gTTS/Piper environment was created.

Run the validators:

```bat
node .\scripts\validate-phase-beta.mjs
```

```bat
node .\scripts\validate-phase-beta-1.mjs
```

Build the frontend:

```bat
npm run build
```

Compile the Rust backend:

```bat
cargo check --manifest-path .\src-tauri\Cargo.toml
```

Run provider tests:

```bat
cargo test --manifest-path .\src-tauri\Cargo.toml ai_provider
```

Start Desktop Buddy:

```bat
npm run tauri dev
```

Stop at the first failed command and preserve output beginning with the first error line.

## Acceptance tests

### Local time

Ask:

```text
What is the time right now?
```

Expected: a direct answer from the computer clock. It must not say that it lacks access to the time.

Also test:

```text
What's today's date?
What is my time zone?
```

### Preset routing

Ask the standalone phrase:

```text
I love you
```

Expected: local preset reply.

Then ask:

```text
I love you, but help me explain the memory graph
```

Expected: routed AI reply rather than the short preset.

### Casual stop toggle

Use continuous conversation with **Voice commands can end casual talk** enabled. Say `goodbye`, `go to sleep` or `shut up`.

Expected: the reply plays once and continuous listening stops. Desktop Buddy and Windows stay open.

Disable the toggle and repeat. Expected: the reply may still be used, but continuous listening remains active.

Say:

```text
Shut the computer down
```

Expected: Desktop Buddy says computer control is not enabled and performs no computer action.

### Asterisk cleanup

Type a message containing an uncensored curse word and ask the AI to repeat or discuss it. Expected: Desktop Buddy does not insert or speak star characters itself.

If browser speech recognition returns `****`, the UI should replace the stars with `[censored word]` and explain that the recognizer removed the original word before the application received it.

### Episodic memory and yesterday

On one day, say:

```text
I would like to eat pancakes tomorrow.
```

On the next local calendar day, ask:

```text
What did I prefer yesterday?
```

Expected: the AI receives yesterday’s timestamped episodic turn as evidence and identifies pancakes. The turn should appear in Memory with an importance label; it should not be forced into a permanent favourite-food fact.

### Irrelevant-memory protection

Save or mention an unrelated fact, then ask an unrelated technical question.

Expected: the reply must not begin with `I remember something related` and must not recite the unrelated fact.

### Memory correction

Open Memory, choose a turn/fact, press **Edit**, correct it and search again.

Expected: corrected text is displayed and used in retrieval.

### Stable answer reuse

Ask a stable question, receive an answer, then ask the exact same question again.

Expected: Desktop Buddy may return the previous answer locally. Repeat with a current question such as the time; it must calculate the current value rather than reuse the earlier answer.

### Edge TTS

Open Settings, choose **Microsoft Edge neural voice**, select a voice, and use Talk.

Expected: natural online neural speech. Test at least:

- Neerja or Prabhat for Indian English;
- Ava/Emma/Andrew/Brian for US English;
- Sonia/Libby/Ryan/Thomas for UK English.

If synthesis fails with `No module named edge_tts`, rerun the installation command using the exact Python path shown by Desktop Buddy.
