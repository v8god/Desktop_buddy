# Desktop Buddy Project State Ledger — Beta.5 + Phase 8 Foundation

## Current implementation state

- Desktop application: Tauri 2 + React + TypeScript.
- Character: Live2D/Cubism runtime behind a character abstraction.
- Window: transparent desktop overlay with dragging, radial controls, typing/idle/voice/task animation events.
- Voice input: browser selected-language recognition and optional local multilingual recognition.
- Voice output: Windows/system, Piper, gTTS, Edge TTS, custom voice profiles, and optional XTTS paths.
- Provider layer: secure Rust-side multi-provider routing with operating-system credential storage, health, quota/cooldown, failover, and custom endpoint support.
- Memory: SQLite/FTS, episodic turns, durable facts, Review queue, collections, person profiles, answer reuse, graph links, Markdown/Obsidian vault, and standalone graph viewer.
- Personality: editable female/male factory profiles plus runtime overrides and reset.
- AI reactions: schema-validated mood/expression/high-level motion requests.
- Tasks: persistent SQLite task/event database, monitor UI, validated transitions, simulations, provider activity, and approval proposals.

## Current phase

Phase Beta.5 is complete in source and Phase 8 has begun with its foundation implementation. Full acceptance still requires the user's real Windows repository to pass:

```text
npm run build
cargo check --manifest-path .\src-tauri\Cargo.toml
cargo test --manifest-path .\src-tauri\Cargo.toml ai_provider
npm run tauri dev
```

## Critical source locations

```text
src/config/personalities/female.default.json
src/config/personalities/male.default.json
src/personality/services/PersonalityService.ts
src/ai/models/AIConversationEnvelope.ts
src/ai/agents/RoutedProviderVoiceAgent.ts
src/memory/services/MemoryService.ts
src/tasks/models/TaskTypes.ts
src/tasks/services/TaskService.ts
src/tasks/storage/TaskStore.ts
src/ui/components/PersonalityPanel.tsx
src/ui/components/TaskMonitorPanel.tsx
src/services/voice-manager/ConversationPresetLibrary.ts
src/services/voice-manager/VoiceConversationController.ts
src-tauri/src/tasks.rs
```

## Security boundaries

- Provider keys remain in the operating-system credential vault.
- The frontend does not receive saved secrets back.
- AI reaction output is allowlisted and cannot execute arbitrary code.
- AI memory output is treated as a proposal and filtered locally.
- AI task intents create records/approval requests, not tool execution.
- No unrestricted shell, browser, file, app, email, calendar, or memory access exists in this phase.

## Exact-repository continuity

The patch records only files introduced or modified by the cumulative phases. The full repository on the user's computer remains the source of truth for all unrelated files and local edits. Use the existing project-state exporter after successful acceptance testing to preserve hashes, source structure, configs, tool versions, and Git state without uploading large model/dependency folders or secrets.
