# Phase Beta.2 — Multilingual Speech and Edge Reliability

Phase Beta.2 is a corrective and capability-expansion iteration placed after Phase Beta.1 and before Phase 8. It keeps the secure multi-provider and memory systems intact while making the conversation layer more reliable and multilingual.

## Implemented scope

### Edge TTS reliability

The Edge speech route no longer treats one transient `NoAudioReceived` response as a complete failure.

For each speech chunk Desktop Buddy now:

1. tries the selected voice with the configured speed and pitch;
2. retries the same voice with neutral prosody;
3. tries compatible language/gender fallback voices;
4. falls back to the configured Windows system voice or gTTS when every Edge attempt fails;
5. shows a short user-facing notice while writing full diagnostics to `edge-tts.log` in the Tauri application log directory.

Long replies are divided at sentence boundaries so playback starts sooner and a failure affects only one smaller chunk.

### Dynamic Edge voice catalogue

The Rust backend asks the project-local Edge TTS package for its current structured voice list. Successful results are cached as `voice-catalog.json`. When discovery is unavailable, Desktop Buddy uses the cached list and then a small bundled emergency list.

Settings contains a manual **Refresh Edge voice catalogue** action. The application stores a preferred Edge voice separately for each language and character gender preference.

### Multilingual reply control

Input recognition language, AI reply language, and TTS voice language are now separate concepts.

Reply modes:

- **Follow the language I use** — the response follows the detected input language.
- **Always answer in the selected language** — input can be in another language while output remains fixed.
- **Mixed language allowed** — the AI may use the selected language together with English naturally.

Local language commands are handled before the provider request. Examples:

- `Answer me in Hindi.`
- `Hindi mein baat karo.`
- `From now on, reply in Spanish.`
- `Switch to Russian.`
- `Use Hinglish.`
- `Follow whichever language I speak.`
- `Answer this in Spanish: explain recursion.`

A command with text after a colon affects that request only. A standalone switch changes the saved reply preference.

### Multilingual local responses

Time, date, time-zone, preset, casual-stop, and computer-control warning responses include localized paths for Hindi, Spanish, and Russian. The provider always receives an explicit language instruction.

### Mixed-language speech

Clear script changes are segmented before speech. For example:

```text
हाँ, this should work now.
```

can use a Hindi voice for the Devanagari segment and an English or multilingual voice for the Latin segment. Romanized mixed language such as Hinglish prefers a compatible multilingual voice when one is available.

### Optional local automatic multilingual recognition

Browser speech recognition remains the lightweight default and listens mainly for one selected BCP-47 language.

The optional **Auto multilingual — local Whisper** mode records one utterance in WebView2 and sends the recording only to the local Tauri backend. The backend invokes `voice-engine/whisper_bridge.py` through the project's isolated Python environment. The bridge uses `faster-whisper` for local language detection and transcription.

Available model sizes:

- `tiny` — fastest and least accurate;
- `base` — balanced default;
- `small` — more accurate but heavier.

The first use may download the selected Whisper model. Audio is not sent to the configured AI provider. The resulting transcript may later be included in the normal text conversation request.

## Important boundaries

- Edge TTS remains an unofficial online speech route and can be interrupted by Microsoft-side changes or networking. The fallback chain is therefore required.
- Automatic multilingual recognition is optional and heavier than browser recognition. The current one-shot Python bridge loads a model for each utterance, so it may take several seconds on CPU. A persistent local transcription worker is a later optimization.
- Language identification is probabilistic. Raw/corrected transcript support and user-editable memory remain necessary.
- General web search, browser reading, computer control, and application automation are not added by this phase.
- The patch is designed for the current development repository. Release packaging must include the `voice-engine` bridge and requirements in Phase 9 resource configuration.

## Principal files

```text
src/services/voice-manager/LanguageIntentResolver.ts
src/services/voice-manager/EdgeVoiceResolver.ts
src/services/voice-manager/MultilingualSpeechRecognitionService.ts
src/services/voice-manager/EdgeTtsSynthesisService.ts
src/services/voice-manager/VoiceConversationController.ts
src/services/voice-manager/VoiceConversationTypes.ts
src/services/preferences/BuddyPreferenceStore.ts
src/ui/components/CharacterQuickPanel.tsx
src/ui/pages/DesktopBuddyOverlay.tsx
src/ai/agents/LocalUtilityResponder.ts
src/ai/agents/RoutedProviderVoiceAgent.ts
src/memory/agents/MemoryAwareVoiceAgent.ts
src-tauri/src/lib.rs
voice-engine/whisper_bridge.py
voice-engine/requirements-multilingual.txt
scripts/validate-phase-beta-2.mjs
```
