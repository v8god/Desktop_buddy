# Phase Beta — Secure Multi-Provider AI Access

## Architecture

```text
React settings / conversation
          |
          | Tauri commands (never returns saved key values)
          v
Rust AI provider router
    |                 |
    |                 +-- masked provider/key metadata JSON
    |
    +-- operating-system credential vault
          |
          +-- provider HTTP request
```

On Windows, secrets are stored through the native credential store exposed by the Rust `keyring` crate. The metadata file contains IDs, labels, priorities, status, masked suffixes, timestamps, quota information and routing settings only.

## Built-in providers

- Google Gemini (`google-gemini` protocol)
- OpenRouter (OpenAI-compatible)
- OpenAI (OpenAI-compatible)
- Anthropic Claude (`messages` protocol)
- Groq (OpenAI-compatible)
- Mistral AI (OpenAI-compatible)

Model IDs remain editable because providers add, rename and retire models independently of Desktop Buddy releases. The bundled defaults are starting values, not a guarantee that every account has access to every model.

## Custom endpoint support

A custom endpoint can be configured as either:

1. **OpenAI-compatible JSON** — sends `model`, `messages`, `temperature`, `max_tokens`, and `stream: false`; expects `choices[0].message.content`.
2. **Simple JSON** — sends `model`, `prompt`, `messages`, `temperature`, and `max_tokens`; accepts common response fields such as `response`, `text`, `answer`, `output`, `output_text`, or `message.content`.

A health path is optional. Without one, the Test operation makes a tiny generation request.

## Routing behaviour

1. Enabled providers are ordered by provider priority.
2. Credentials inside each provider are ordered by health, known low-quota state, key priority and creation time.
3. Invalid keys are excluded.
4. Temporary 429/provider/network failures enter cooldown.
5. Exhausted credentials remain unavailable until the user resets/replaces them or a later provider-specific reset implementation supplies a known reset time.
6. A compatible backup credential is tried.
7. If cross-provider failover is enabled, another provider is tried.
8. The selected provider/key is recorded as metadata and shown in Settings.
9. Routes are filtered against declared capabilities; the Beta patch declares and validates the `text` capability.

When OpenRouter returns an ordinary rate-limit 429, the router skips the remaining OpenRouter keys and moves to another provider because OpenRouter states that adding accounts or keys does not increase its globally governed rate limits. Credit/quota failures still mark the affected credential exhausted.

## Quota knowledge

Desktop Buddy can only act on “almost exhausted” information when a provider exposes reliable usage data. OpenRouter exposes current-key limit and remaining-credit information through its key endpoint. Desktop Buddy refreshes that information automatically when it is stale (currently a five-minute cache), and the Test button can refresh it on demand. Known low-quota credentials are moved behind healthier keys.

When quota information is unavailable, Desktop Buddy performs reactive failover on provider errors and must not invent a remaining percentage.

## Conversation connection

The existing `MemoryAwareVoiceAgent` now delegates ordinary answers to `RoutedProviderVoiceAgent`. It still handles exact deterministic memory-list/profile queries locally. If no AI route is configured, the previous local demo agent remains available.

Phase 8 will add personality prompts, structured emotions, memory interpretation and richer answer reuse. Beta intentionally returns normal text and a neutral reaction.

## Security guarantees in this patch

- API keys are not hardcoded in TypeScript or Rust source.
- Saved keys are not written to the provider metadata JSON.
- Saved keys are not returned by Tauri commands.
- Network requests happen in Rust.
- Error messages are truncated and the active secret is redacted if echoed by a provider/library.
- Project-state export continues to exclude private credentials and app-data stores.
- Custom remote endpoints require HTTPS; plain HTTP is allowed only for localhost/127.0.0.1 development endpoints.

## Files

### Rust

- `src-tauri/src/ai_provider.rs`
- `src-tauri/src/lib.rs`
- `src-tauri/Cargo.toml`

### TypeScript / React

- `src/ai/models/AIProviderTypes.ts`
- `src/ai/services/AIProviderService.ts`
- `src/ai/agents/RoutedProviderVoiceAgent.ts`
- `src/ui/components/AIProviderPanel.tsx`
- `src/ui/components/CharacterQuickPanel.tsx`
- `src/ui/pages/DesktopBuddyOverlay.tsx`
- `src/services/voice-manager/VoiceConversationTypes.ts`
- `src/services/voice-manager/VoiceConversationController.ts`
- `src/memory/agents/MemoryAwareVoiceAgent.ts`
- `src/index.css`


## Responsible key rotation

Credential rotation is for reliability across credentials, projects or providers that the user is authorized to use. It is not intended to bypass provider restrictions. Several keys can share the same account-, organization- or project-level quota; in that case rotating keys will not create more capacity. Desktop Buddy obeys provider errors and cooldowns rather than repeatedly hammering a limited service.
