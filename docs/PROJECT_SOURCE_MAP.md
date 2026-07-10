# Desktop Buddy Source Map — 4 July 2026

The uploaded `src.zip` is the current source-of-truth snapshot for the React/TypeScript side of Desktop Buddy. Future phases should start from this snapshot rather than reconstructing files from old partial patches.

## Application entry

- `src/main.tsx` — React application bootstrap.
- `src/App.tsx` — workbench/overlay route selection.
- `src/index.css` — shared workbench, overlay, radial, panel, personality, task, memory, voice, and diagnostics styling.

## Desktop overlay and UI

- `src/ui/pages/DesktopBuddyOverlay.tsx` — main desktop-buddy composition and cross-system orchestration.
- `src/ui/pages/CharacterWorkbench.tsx` — development workbench.
- `src/ui/components/CharacterRadialMenu.tsx` — top-level interaction tabs/actions.
- `src/ui/components/CharacterQuickPanel.tsx` — panel router for Talk, Memory, AI Activity, Personality, and Settings.
- `src/ui/components/PersonalityPanel.tsx` — runtime personality editor and system rules.
- `src/ui/components/VoiceConversationPanel.tsx` — live conversation status and controls.
- `src/ui/components/MemoryPanel.tsx` — memory search/review/correction interface.
- `src/ui/components/TaskMonitorPanel.tsx` — persistent task status and controls.
- `src/ui/components/AIProviderPanel.tsx` — provider/key/routing configuration.
- `src/ui/components/CustomVoiceProfilePanel.tsx` — custom voice preparation controls.

## Character runtime

- `src/characters/createCharacterSystem.ts` — character system construction.
- `src/characters/services/CharacterService.ts` — engine-neutral character API.
- `src/characters/types/CharacterRuntime.ts` — runtime contract.
- `src/characters/types/CharacterManifest.ts` — character manifest and mount options.
- `src/characters/types/CharacterEvents.ts` — character event definitions.
- `src/characters/manifests/yachiyo.ts` — current Yachiyo character manifest and state groups.
- `src/characters/live2d/Live2DCharacterRuntime.ts` — PIXI/Live2D renderer, model transform, lip sync, and prop integration.
- `src/characters/live2d/Live2DPropLayer.ts` — keyboard, typing particles, and voice indicator.
- `src/characters/live2d/Live2DPropLayer.ts` is the authoritative file for voice-indicator appearance and placement. `VOICE_INDICATOR_GAP` controls the model gap; `layoutVoiceIndicator()` anchors it to rendered bounds.
- `src/characters/live2d/cubism6RenderOrderBridge.ts` — Cubism 6 render-order compatibility.
- `src/characters/live2d/live2dAssetSchemas.ts` — typed model/director schemas.

## Animation

- `src/animation/runtime/DesktopBuddyAnimationEngine.ts` — maps app events to animation requests.
- `src/animation/runtime/CharacterAnimationScheduler.ts` — animation priority/cancellation/cooldowns.
- `src/animation/runtime/RootMotionPlayer.ts` — root-transform animation.
- `src/animation/config/animationProfiles.ts` — state animation definitions.
- `src/animation/types/AnimationTypes.ts` — input events and scheduler types.
- `src/animation/types/AnimationProfiles.ts` — animation profile contracts.

## Conversation and AI

- `src/ai/agents/RoutedProviderVoiceAgent.ts` — local/AI routing and structured response envelope.
- `src/ai/agents/LocalUtilityResponder.ts` — trusted local time/date/time-zone responses.
- `src/ai/conversation/HybridConversationResolver.ts` — compound local preset + AI response routing.
- `src/ai/models/AIConversationEnvelope.ts` — validated reply/reaction/memory/task schema.
- `src/ai/models/AIProviderTypes.ts` — provider configuration, credentials, routing, and result types.
- `src/ai/services/AIProviderService.ts` — provider execution and failover client.
- `src/ai/reactions/CharacterReactionPolicy.ts` — approved reaction mapping and voice prosody.
- `src/ai/reactions/CharacterExpressionCommand.ts` — direct local expression commands.

## Agent connector foundation

- `src/agents/models/AgentTypes.ts` — connector manifests, capabilities, health, normalized run/event contracts and isolation metadata.
- `src/agents/config/AgentConfigurationBoundary.ts` — public configuration plus scoped secret-reference boundary.
- `src/agents/runtime/AgentRegistry.ts` — registration, capability lookup, duplicate protection and health snapshots.
- `src/agents/runtime/AgentConnectorRuntime.ts` — health, execution, stream normalization, timeout, cancellation and concurrency.
- `src/agents/runtime/AgentTaskBridge.ts` — maps agent events into the existing persistent TaskService.
- `src/agents/connectors/FunctionAgentConnector.ts` — lightweight future agent adapter.
- `src/agents/connectors/EchoAgentConnector.ts` — deterministic Phase Alpha validation connector.
- `src/agents/createAgentSystem.ts` — composition root for registry/runtime/config/task bridge.
- `src/agents/testing/AgentConnectorSelfTest.ts` — runtime isolation self-test.
- `src/agents/index.ts` — public connector-foundation exports.

## Personality

- `src/config/personalities/female.default.json` — female factory personality.
- `src/config/personalities/male.default.json` — male factory personality.
- `src/personality/models/PersonalityTypes.ts` — profile schema.
- `src/personality/services/PersonalityService.ts` — factory/runtime profile loading, saving, reset, and system context.
- `src/ui/components/PersonalityPanel.tsx` — UI editor.

## Local conversation presets

- `src/config/ConversationPresets.ts` — fallback replies and continuous-mode greetings.
- `src/config/LocalVoiceResponses.ts` — legacy/local voice response support; review before removing because existing imports may still depend on it.
- `src/services/voice-manager/ConversationPresetLibrary.ts` — matching and localization.

## Voice

- `src/services/voice-manager/VoiceConversationController.ts` — conversation lifecycle and playback controls.
- `src/services/voice-manager/VoiceConversationTypes.ts` — shared voice/reaction request and state types.
- `src/services/voice-manager/BrowserSpeechRecognitionAdapter.ts` — browser STT.
- `src/services/voice-manager/MultilingualSpeechRecognitionService.ts` — optional local multilingual STT bridge.
- `src/services/voice-manager/BrowserSpeechSynthesisService.ts` — Windows/browser speech synthesis.
- `src/services/voice-manager/EdgeTtsSynthesisService.ts` — Edge neural TTS.
- `src/services/voice-manager/GTtsSynthesisService.ts` — gTTS.
- `src/services/voice-manager/PiperVoiceSynthesisService.ts` — Piper.
- `src/services/voice-manager/LocalVoiceCloneSynthesisService.ts` — cloned voice playback.
- `src/services/voice-manager/PreGeneratedVoicePackSynthesisService.ts` — fixed voice-pack responses.
- `src/services/voice-manager/CustomVoiceProfileService.ts` — custom voice profile storage/preparation.
- `src/services/voice-manager/LocalVoiceEngineProcessService.ts` — local engine process lifecycle.
- `src/services/voice-manager/VoiceSampleRecorder.ts` and `VoiceSampleAudioProcessor.ts` — sample capture/processing.
- `src/services/voice-manager/CharacterLanguageStyle.ts` — gendered grammar/local prompts.
- `src/services/voice-manager/LanguageIntentResolver.ts` — language switches/detection helpers.
- `src/services/voice-manager/EdgeVoiceResolver.ts` and `VoiceCatalog.ts` — language/gender voice resolution.
- `src/services/voice-manager/SpeechTextSanitizer.ts` — speech-safe output cleanup.

## Memory

- `src/memory/services/MemoryService.ts` — central memory orchestration.
- `src/memory/storage/MemoryStore.ts` — Tauri command client for persistent storage.
- `src/memory/models/MemoryTypes.ts` — entries, snapshots, and correction types.
- `src/memory/extraction/DeterministicFactExtractor.ts` — deterministic facts/collections/corrections.
- `src/memory/intelligence/MemoryTaxonomy.ts` — AI-assisted classification policy.
- `src/memory/structured/StructuredMemory.ts` — entities, graph keys, collections, and relations.
- `src/memory/vectors/HashedTokenVectorizer.ts` — local similarity vectors.
- `src/memory/agents/MemoryAwareVoiceAgent.ts` — memory-aware conversation wrapper.

## Tasks

- `src/tasks/models/TaskTypes.ts` — task states, records, events, failure categories, and metadata.
- `src/tasks/storage/TaskStore.ts` — Tauri task command client.
- `src/tasks/services/TaskService.ts` — task state machine, provider tasks, simulation, and context.
- `src/ui/components/TaskMonitorPanel.tsx` — task UI.

## Desktop hooks and windowing

- `src/app/window/DesktopWindowService.ts` — Tauri overlay/window operations and overlay dimensions.
- `src/app/events/TypedEventBus.ts` — typed local event bus.
- `src/services/desktop-hooks/GlobalKeyboardActivityMonitor.ts` — typing detection.
- `src/services/desktop-hooks/GlobalCursorTracker.ts` — cursor-to-look-target bridge.
- `src/services/desktop-hooks/SystemIdleMonitor.ts` — active/sleepy/sleep stages.
- `src/services/preferences/BuddyPreferenceStore.ts` — current user preferences and migration.

## Development-only harnesses

Files ending in `.backup` are historical references and are not build inputs. `src/components/ExpressionTestHarness.tsx` is the active harness.

## Cursor-follow and drag lifecycle restoration

- `src/services/desktop-hooks/CursorLookMapping.ts` — pure normalized cursor-to-PIXI-world mapping used by the Live2D runtime.
- `src/app/window/WindowDragPhysics.ts` — pure gentle-release versus fast-throw analysis.
- `src/app/window/DesktopWindowService.ts` — observes native window movement long enough to represent the real drag lifecycle and returns the release outcome.
- `src/animation/runtime/RootMotionPlayer.ts` — supports looping root motion for duration-less states.
- `src/animation/config/animationProfiles.ts` — owns continuous `dragged` wobble, `drag_release` settling shake, and existing throw/landing profiles.
- `src/ui/pages/DesktopBuddyOverlay.tsx` — keeps global cursor tracking active through authored animations and forwards measured drag outcomes.

## Phase Gamma planning and multi-agent runtime

- `src/agents/planning/AgentPlanningTypes.ts` — plans, steps, routes, results, and recovery contracts.
- `src/agents/planning/AgentCapabilityRouter.ts` — capability, health, load, and preference-based connector ranking.
- `src/agents/planning/AgentRecoveryPolicy.ts` — bounded retry, connector fallback, optional continuation, and plan-failure decisions.
- `src/agents/planning/DeterministicTaskDecomposer.ts` — validated explicit plan construction and cycle detection.
- `src/agents/planning/MultiAgentCoordinator.ts` — dependency scheduling, persistent parent/subtasks, delegation, cancellation, and result aggregation.
- `src/agents/testing/MultiAgentCoordinatorSelfTest.ts` — deterministic research→write dependency test and cycle rejection.
