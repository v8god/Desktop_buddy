# Desktop Buddy — Response Routing and Structured-Output Hotfix

## Problem fixed

Some providers returned an almost-valid Phase 8 JSON envelope. When strict JSON parsing failed, the old fallback treated the entire provider output as ordinary reply text. That caused the chat bubble and TTS to expose fields such as:

- `reaction`
- `memoryProposals`
- `taskIntent`
- expression and animation IDs

The same issue could pollute reusable answer memory.

## New response boundary

Provider output is now handled in this order:

1. strict JSON envelope parsing;
2. tolerant recovery of `reply`, `reaction`, `memoryProposals`, and `taskIntent` independently;
3. final known-envelope extraction before UI/TTS;
4. short safe formatting error only when no reply can be recovered.

Only `reply` reaches the visible response and speech engine. Reaction metadata drives the character. Memory proposals go to the memory organizer. Task intent goes to the Task Monitor.

## Expression filtering

Stage directions and structured labels are removed from visible/spoken text when they look like character-control metadata, for example:

- `*smiles*`
- `[angry]`
- `(sarcastically)`
- `Expression: annoyed`
- `Reaction: proud`

The matching reaction still reaches the animation system through the separate validated reaction field.

## Source routing

The routing order is now explicit:

1. exact local language command, preset, expression command, clock/date/time-zone utility;
2. confirmed direct local memory for simple personal-memory questions;
3. stable local answer cache when valid;
4. persistent collections and named-person profile logic;
5. configured AI provider with relevant memory and verified local evidence.

A compound query can carry several evidence sources into one AI response. For example, a local time value, the user's saved name, and a general explanation can be combined in one answer.

A standalone question such as `What is my name?` is answered from confirmed local memory without spending provider tokens. If the memory does not exist, the provider may respond, but its system rules explicitly forbid guessing personal facts.

## Files changed

- `src/ai/models/AIConversationEnvelope.ts`
- `src/ai/agents/RoutedProviderVoiceAgent.ts`
- `src/services/voice-manager/SpeechTextSanitizer.ts`
- `src/memory/services/MemoryService.ts`
- `src/memory/agents/MemoryAwareVoiceAgent.ts`
- `scripts/validate-response-routing.mjs`
