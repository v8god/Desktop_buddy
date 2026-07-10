# Desktop Buddy Phase Beta.4 — Install and Test

## Install

Close Desktop Buddy and stop `npm run tauri dev`.

Extract the cumulative Beta.4 archive into:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

Allow matching files to be replaced.

Open Command Prompt:

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
```

Verify the changed files:

```bat
dir .\src\services\voice-manager\VoiceConversationController.ts
dir .\src\services\voice-manager\EdgeTtsSynthesisService.ts
dir .\scripts\validate-phase-beta-4.mjs
dir .\docs\PHASE_BETA_4_VOICE_STABILITY.md
```

## Validate

Run one command at a time:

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
npm run build
```

```bat
cargo check --manifest-path .\src-tauri\Cargo.toml
```

```bat
cargo test --manifest-path .\src-tauri\Cargo.toml ai_provider
```

```bat
npm run tauri dev
```

Stop at the first failed command and preserve the output beginning with the first error.

## Acceptance tests

### A. Empty turn recovery

1. Start continuous conversation.
2. Stay silent once and let the retry prompt finish.
3. Speak normally on the next attempt.
4. Confirm the transcript appears and the AI responds.
5. Repeat with silence on attempt 1 and speech on attempt 2 several times.

Expected: one missed turn never poisons later attempts. A successful transcript resets the displayed count to zero.

### B. Three-empty limit

Stay silent for three complete attempts with the default limit of 3.

Expected: the counter reaches 3 once and continuous mode stops. No duplicate empty events should be counted for one microphone attempt.

### C. Stop during Edge generation and playback

1. Select Edge TTS.
2. Ask for a long answer.
3. Press Stop immediately while speech is being prepared.
4. Repeat while audio is already playing.

Expected: audio ends, no gTTS/Windows voice starts, and the Talk tab permits a new instruction.

### D. Pause and Resume

1. Ask for a long Edge response.
2. Press Pause immediately, including before audio begins.
3. Wait, then press Resume.

Expected: the same Edge reply resumes. It must not change to Google or Windows speech.

### E. Mute

Mute while Edge is preparing or playing a response.

Expected: current speech stops immediately, voice output remains disabled, and no fallback engine speaks.

### F. Talk scrolling

Ask for a response long enough to fill the panel, reopen Talk if needed, and scroll from top to bottom.

Expected: the whole Talk view scrolls and the playback toolbar remains reachable at the top.
