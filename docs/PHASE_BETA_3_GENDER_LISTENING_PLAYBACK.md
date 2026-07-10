# Phase Beta.3 — Gendered Language, Listening Safety, Playback Control, and Concurrent Typing

Phase Beta.3 closes the interaction problems found after multilingual speech was introduced. It does not begin the Phase 8 personality or autonomous reaction system. It makes the current voice pipeline predictable enough for Phase 8 to build on.

## 1. Character gender is now an end-to-end conversation property

Desktop Buddy resolves the active speech gender from the current character when **Voice gender** is set to **Follow character**. The normalized agent request carries that result as `characterGender`.

The routed AI system prompt now requires one consistent character form:

- female character → feminine self-reference and agreement;
- male character → masculine self-reference and agreement;
- the user's gender is never inferred or changed;
- slash alternatives such as `करता/करती` or `готов/готова` are rejected in final replies.

The generic instruction applies to every configured reply language. Additional examples are supplied for languages where speaker gender is especially visible, including Hindi, Russian, Spanish, and French.

Local, non-AI replies also receive the active gender. Examples include Hindi and Russian language-change confirmations, casual stop replies, safety messages, and no-speech prompts.

## 2. Voice selection cannot cross the active character gender

The Edge voice resolver now treats gender as a hard boundary. A previously saved male voice is not reused after switching to a female character, and a previously saved female voice is not reused for a male character.

Voice selection order is:

1. saved voice for the current language, only when its gender matches;
2. exact language and matching gender;
3. same language family and matching gender;
4. matching-gender multilingual voice;
5. another matching-gender voice.

If no matching Edge voice exists, the Edge resolver returns no route and the controller uses the configured fallback rather than silently crossing gender.

The Settings catalogue is filtered by the currently effective gender. Old per-language choices remain saved, so switching back to the earlier character gender can restore them.

### TTS boundary

Edge, system voices, Piper, and custom profiles expose gender metadata and can be filtered. gTTS does not expose a reliable gender-selection control; therefore strict male/female voice matching is best achieved with Edge, Piper, a suitable Windows voice, or a prepared custom voice.

## 3. Empty-listening safety

Continuous conversation no longer waits forever when no usable phrase is detected.

For each empty turn Desktop Buddy:

1. stops the current recognition attempt;
2. increments the consecutive no-speech counter;
3. produces a localized, gender-correct retry message;
4. restarts continuous listening when the configured limit has not been reached;
5. ends continuous listening when the limit is reached.

The English default is:

> I didn't catch that. Can you repeat that again?

The default limit is three consecutive empty attempts. The Talk tab allows the user to configure:

- whether the retry prompt is spoken;
- the number of empty attempts, from 1 to 10;
- how long continuous mode waits before one empty attempt is counted.

Any successfully typed or recognized message resets the counter to zero.

This safety rule applies to continuous/casual listening. A manual push-to-talk turn may still display the retry message, but it does not automatically create an endless retry loop.

## 4. Manual speech playback controls

The Talk tab now exposes four explicit controls:

- **Pause** — pause the current spoken reply;
- **Resume** — continue it;
- **Stop** — end it immediately and allow another instruction;
- **Restart** — replay the current reply from its beginning.

Edge TTS and Windows speech synthesis support native pause/resume. If another engine does not expose exact pause state, Desktop Buddy cancels playback and resumes from the beginning with a clear notice.

**Stop** is intentionally different from ending the whole continuous session. When continuous mode is active, stopping the current answer returns to listening so the user can interrupt a long or incorrect reply and speak again.

**Restart** is the current rewind behavior. Arbitrary seeking to a specific sentence or timestamp is not implemented in this phase.

## 5. Smart Space push-to-talk

The Windows push-to-talk detector now requires a deliberate 500 ms hold rather than reacting to an ordinary space keystroke.

A Space gesture is suppressed when:

- a text input, textarea, select, contenteditable element, or textbox is focused inside Desktop Buddy;
- the global keyboard monitor currently considers the user to be typing;
- a non-Space typing key was detected during the previous second;
- Shift, Ctrl, Alt, or a Windows key is held.

The frontend and Rust backend both apply guards. This substantially reduces accidental microphone activation while writing in Desktop Buddy or another application.

A long held Space in an external editor can still be ambiguous to a global detector, especially after a long pause with no other keystrokes. The 500 ms hold and recent-typing guard are the deliberate compromise until later computer-control phases can use richer foreground-application context.

## 6. Typing and voice animation are composed

The global typing monitor now remains active while Talk is open and while the voice controller is listening, thinking, or speaking.

When the user types while the character is speaking:

- the typing motion and keyboard prop remain the full-body animation layer;
- `setVoiceActivity` continues to drive the voice/output layer, including mouth activity;
- a voice-state change no longer permanently removes the typing animation;
- when typing stops, the appropriate listening, thinking, or speaking animation is restored.

This avoids choosing between “show typing” and “show voice.” The two signals are intentionally treated as different animation layers.

## 7. Files introduced or changed

Primary Beta.3 files:

- `src/services/voice-manager/CharacterLanguageStyle.ts`
- `src/services/voice-manager/VoiceConversationTypes.ts`
- `src/services/voice-manager/VoiceConversationController.ts`
- `src/services/voice-manager/LanguageIntentResolver.ts`
- `src/services/voice-manager/ConversationPresetLibrary.ts`
- `src/services/voice-manager/EdgeVoiceResolver.ts`
- `src/services/voice-manager/EdgeTtsSynthesisService.ts`
- `src/services/preferences/BuddyPreferenceStore.ts`
- `src/ai/agents/RoutedProviderVoiceAgent.ts`
- `src/memory/agents/MemoryAwareVoiceAgent.ts`
- `src/ui/components/CharacterQuickPanel.tsx`
- `src/ui/pages/DesktopBuddyOverlay.tsx`
- `src/index.css`
- `src-tauri/src/lib.rs`
- `scripts/validate-phase-beta-3.mjs`

## 8. Phase boundary

Phase Beta.3 does not yet add:

- editable tsundere/male personalities;
- AI-selected Live2D emotions;
- task monitoring;
- task persistence or simulated agents;
- browser search or computer control.

Those remain Phase 8 and later roadmap work. Phase 8 begins only after the Beta.3 validators, TypeScript build, Rust check, and acceptance tests pass in the complete Windows repository.
