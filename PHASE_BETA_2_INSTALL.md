# Phase Beta.2 — Installation and Acceptance Guide

This archive is cumulative through Phase Beta.2. Apply it over the current Desktop Buddy repository after backing up or committing the working tree.

## 1. Extract the patch

Close Desktop Buddy and stop every running `npm run tauri dev` process.

Extract the archive directly into:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

Allow `src`, `src-tauri`, `voice-engine`, `scripts`, and `docs` to merge. Replace matching patch files.

## 2. Open Command Prompt in the project

Run each command separately:

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
```

Verify the new files:

```bat
dir .\src\services\voice-manager\LanguageIntentResolver.ts
dir .\src\services\voice-manager\EdgeVoiceResolver.ts
dir .\src\services\voice-manager\MultilingualSpeechRecognitionService.ts
dir .\voice-engine\whisper_bridge.py
dir .\scripts\validate-phase-beta-2.mjs
```

## 3. Keep Edge TTS in the project environment

Use Desktop Buddy's Python 3.12 virtual environment, not the global Python 3.14 command:

```bat
.\voice-engine\.venv\Scripts\python.exe -m pip install --upgrade edge-tts aiohttp certifi
```

Confirm Edge TTS:

```bat
.\voice-engine\.venv\Scripts\python.exe -m pip show edge-tts
```

Optional direct test:

```bat
.\voice-engine\.venv\Scripts\python.exe -m edge_tts --voice en-IN-NeerjaNeural --text "Desktop Buddy Edge test." --rate=+0% --pitch=+0Hz --write-media edge-beta2-test.mp3
```

```bat
start "" edge-beta2-test.mp3
```

Do not type `+0%%` at an interactive Command Prompt. The correct value there is `+0%`.

## 4. Optional: install automatic multilingual recognition

Skip this section when browser recognition is sufficient. Edge TTS and language-switched typed replies work without Whisper.

Install the optional local recognizer:

```bat
.\voice-engine\.venv\Scripts\python.exe -m pip install -r .\voice-engine\requirements-multilingual.txt
```

Confirm it imports:

```bat
.\voice-engine\.venv\Scripts\python.exe -c "from faster_whisper import WhisperModel; print('faster-whisper ready')"
```

The first transcription may download the selected `tiny`, `base`, or `small` model. Start with `base`; choose `tiny` when CPU/RAM or response time is a concern.

## 5. Run validators

```bat
node .\scripts\validate-phase-beta.mjs
```

```bat
node .\scripts\validate-phase-beta-1.mjs
```

```bat
node .\scripts\validate-phase-beta-2.mjs
```

All must end with a passed message.

## 6. Build checks

```bat
npm run build
```

```bat
cargo check --manifest-path .\src-tauri\Cargo.toml
```

```bat
cargo test --manifest-path .\src-tauri\Cargo.toml ai_provider
```

Stop at the first error. Preserve the output beginning with the first error line instead of continuing and mixing failures together.

## 7. Start Desktop Buddy

```bat
npm run tauri dev
```

## Acceptance test A — dynamic Edge catalogue

1. Open the radial menu.
2. Open **Settings**.
3. Choose **Microsoft Edge neural voice**.
4. Press **Refresh Edge voice catalogue**.
5. Confirm that multiple languages appear without a rebuild.
6. Configure at least:
   - English: `en-IN-NeerjaExpressiveNeural` or `en-IN-NeerjaNeural`;
   - Hindi: `hi-IN-SwaraNeural`;
   - Spanish: `es-ES-ElviraNeural`;
   - Russian: `ru-RU-SvetlanaNeural`.

## Acceptance test B — Edge retry and fallback

1. Keep Edge as the selected voice source.
2. Set **Edge failure fallback** to **Windows system voice**.
3. Ask for a long answer containing several sentences.
4. Confirm that speech is played in smaller natural chunks.
5. Temporarily disconnect the internet and submit a local preset such as `thank you`.
6. Confirm that the panel shows a short fallback notice rather than a Python traceback.
7. Reconnect the internet before testing provider-backed replies.

Detailed Edge errors are written to `edge-tts.log` in Desktop Buddy's Tauri application log directory.

## Acceptance test C — persistent language switching

Submit:

```text
Answer me in Hindi.
```

Expected:

- the confirmation is in Hindi;
- the saved reply mode becomes fixed Hindi;
- a following question is answered in Hindi;
- Edge selects the configured Hindi voice.

Repeat with:

```text
Switch to Spanish.
```

and:

```text
Switch to Russian.
```

## Acceptance test D — one-answer language override

While the saved language is English, submit:

```text
Answer this in Spanish: explain recursion simply.
```

Expected:

- that answer is in Spanish;
- the next ordinary answer returns to the saved English preference.

## Acceptance test E — follow and mixed modes

Submit:

```text
Follow whichever language I speak.
```

Then type one message in English and one in Hindi. Each reply should follow the current input language.

Submit:

```text
Use Hinglish.
```

The reply style may mix Hindi and English naturally. The TTS resolver should prefer a multilingual voice for Romanized mixed text and segment clear Devanagari/Latin changes.

## Acceptance test F — browser selected-language input

1. Select **Selected language — browser recognition**.
2. Select Hindi as the recognition language.
3. Hold Space, wait for the listening state, speak Hindi, then release.
4. Repeat with Spanish and Russian after changing the selected recognition language.

Browser recognition is intentionally single-language-oriented. It may still censor words or mishear code-switching before Desktop Buddy receives the text.

## Acceptance test G — optional automatic multilingual input

Only after installing `faster-whisper`:

1. Choose **Auto multilingual — local Whisper**.
2. Select `base`.
3. Speak an English sentence.
4. Speak a Hindi sentence without changing settings.
5. Speak a Spanish or Russian sentence.
6. Confirm that the detected language appears and the AI follows the chosen reply-language mode.

The first run is slower because the model may download and initialize. Audio remains local; only the resulting text enters the normal AI conversation pipeline.

## Acceptance test H — regressions

Confirm that all earlier behavior still works:

- current time/date uses the local clock;
- presets are used only for exact short inputs;
- longer inputs containing a preset phrase reach the AI;
- casual goodbye/sleep/shut-up commands obey the toggle;
- Markdown stars are not spoken;
- episodic memory stores safe turns;
- unrelated memory is not prefixed to answers;
- configured provider keys remain masked and routed through Rust.

## Completion rule

Do not begin Phase 8 until:

- all three validators pass;
- `npm run build` passes;
- `cargo check` passes;
- Edge retry/fallback no longer exposes a traceback;
- language switching works for typed input;
- at least one browser language test passes;
- optional Whisper tests pass only when that component is installed.
