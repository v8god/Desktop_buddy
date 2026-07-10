# Phase Beta.3 — Installation and Acceptance Guide

This archive is cumulative through Phase Beta.3. Apply it over the current Desktop Buddy repository after committing or backing up the working tree.

## 1. Extract the patch

Close Desktop Buddy and stop every `npm run tauri dev` process.

Extract the archive directly into:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

Allow `src`, `src-tauri`, `voice-engine`, `scripts`, and `docs` to merge. Replace matching patch files.

## 2. Open Command Prompt in the project

Run commands one at a time:

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
```

Verify the Beta.3 files:

```bat
dir .\src\services\voice-manager\CharacterLanguageStyle.ts
dir .\scripts\validate-phase-beta-3.mjs
dir .\docs\PHASE_BETA_3_GENDER_LISTENING_PLAYBACK.md
```

## 3. Voice dependencies

Keep using the project-local Python environment:

```bat
.\voice-engine\.venv\Scripts\python.exe -m pip install --upgrade edge-tts aiohttp certifi
```

Optional automatic multilingual input still requires:

```bat
.\voice-engine\.venv\Scripts\python.exe -m pip install -r .\voice-engine\requirements-multilingual.txt
```

Do not use the global Python 3.14 executable for Desktop Buddy's voice packages.

## 4. Run all cumulative validators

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

Every command must end with a passed message.

## 5. Build checks

```bat
npm run build
```

```bat
cargo check --manifest-path .\src-tauri\Cargo.toml
```

```bat
cargo test --manifest-path .\src-tauri\Cargo.toml ai_provider
```

Stop at the first failed command and preserve the output beginning with the first error line.

## 6. Start Desktop Buddy

```bat
npm run tauri dev
```

## Acceptance A — female grammar and voice

1. Keep the female character active.
2. In **Settings → Voice gender**, choose **Follow character (female)**.
3. Choose Edge as the voice source.
4. Configure female voices for Hindi, Spanish, and Russian.
5. Say or type `अब से हिंदी में बात करो`.
6. Ask a question that makes the assistant refer to herself, such as `क्या तुम तैयार हो और क्या तुमने मेरी बात समझी?`.

Expected:

- feminine self-reference such as `तैयार हूँ`, `समझ गई`, or another naturally feminine form;
- a female Hindi voice;
- no slash form such as `गया/गई`;
- the user's gender is not guessed.

Repeat in Russian or Spanish with a self-referential question.

## Acceptance B — male grammar and voice

1. Temporarily set **Voice gender** to **Male**, or activate a character tagged as male.
2. Repeat the Hindi/Russian test.

Expected:

- masculine forms such as `समझ गया` or `понял`;
- a male voice for the selected language;
- a saved female Edge voice is not silently reused.

Restore **Follow character** afterward.

## Acceptance C — no-speech fallback

1. Open **Talk**.
2. Enable continuous mode.
3. Leave **Stop after empty attempts** at `3`.
4. Leave **Prompt when nothing is heard** enabled.
5. Do not speak for the configured no-speech wait.

Expected for attempts one and two:

```text
I didn't catch that. Can you repeat that again?
```

After the third consecutive empty attempt:

- the localized final notice is spoken or displayed;
- continuous listening stops;
- the empty-attempt counter shows `3 / 3`;
- one successful typed or spoken input resets the counter.

Change the threshold to another value and repeat briefly to confirm that the setting is live.

## Acceptance D — manual playback controls

1. Ask for a response long enough to speak for at least 15 seconds.
2. Press **Pause**.
3. Confirm audio stops and the button state changes.
4. Press **Resume**.
5. Press **Stop** before the reply ends.
6. Confirm you can immediately type or speak another instruction.
7. Press **Restart** on a completed or interrupted reply.

Expected:

- Edge and Windows voices continue from the paused position;
- unsupported engines may restart from the beginning and must show a notice;
- Stop never closes Desktop Buddy or Windows;
- Restart replays from the beginning.

## Acceptance E — Spacebar while typing

1. Open Desktop Buddy's typed Talk input.
2. Type several sentences containing ordinary spaces.
3. Confirm the microphone never starts.
4. Type in another application and use ordinary spaces.
5. Confirm ordinary key taps do not trigger push-to-talk.
6. Stop typing, focus away from text fields, then deliberately hold Space for at least 500 ms.

Expected:

- normal spaces remain normal text input;
- deliberate hold-Space starts one manual push-to-talk turn;
- Shift+Space, Ctrl+Space, Alt+Space, and Windows-key combinations do not start it.

## Acceptance F — typing during speech

1. Ask Desktop Buddy for a spoken answer.
2. While the answer is playing, type continuously in any application.

Expected:

- the keyboard prop and typing motion remain visible;
- speaking/mouth activity continues;
- ending typing restores the current speaking animation rather than leaving the character in the wrong state.

Repeat while the voice controller is listening and thinking.

## Acceptance G — earlier regressions

Confirm:

- Edge retry/fallback does not expose Python tracebacks;
- language switching still works;
- current time/date still uses the local clock;
- presets still use AI fallthrough for longer inputs;
- unrelated memory is not recited;
- provider credentials remain masked;
- optional local Whisper still transcribes when installed.

## Completion rule

Phase 8 begins only after:

- all four validators pass;
- `npm run build` passes;
- `cargo check` passes;
- female and male language tests pass;
- three-miss continuous shutdown works;
- Pause, Resume, Stop, and Restart work;
- normal typing no longer activates push-to-talk;
- typing motion remains visible while voice activity continues.
