# Phase Epsilon Foundation 3 Roadmap

## Name

**Model-Aware Companion Roles and Active-Window Understanding**

## Baseline

This increment is built directly from the user's validated Epsilon Foundation 2 source snapshot. It extends the current Companion, personality, AI-provider, voice-priority, memory and animation systems. It does not replace them.

## Epsilon coverage advanced by this increment

### Companion Mode roles

The active character can provide a model-aware role catalog:

- Feminine catalog: Standard companion, Girlfriend-style, Sister, Secretary, Attendant, Friend and Mentor.
- Masculine catalog: Standard companion, Boyfriend-style, Brother, Butler, Secretary, Attendant, Friend and Mentor.
- Manual feminine or masculine catalog overrides are available.

Role presets influence delivery, formality, local event wording and AI context instructions. Existing Phase 8 personality controls remain authoritative. Girlfriend-style and boyfriend-style presets are deliberately non-sexual, non-possessive, non-exclusive and non-manipulative.

### Active-window understanding

The user can choose:

- Off
- On demand
- Sampled
- Active contextual observation

The system reads only the current foreground window. It first attempts Windows accessibility/UI Automation text and creates a local summary. Optional AI analysis is a separate setting. Optional image sharing with an image-capable AI provider is an additional separate permission.

### Privacy boundaries

- Screen understanding is opt-in and defaults to on-demand.
- AI screen analysis defaults off.
- Image sharing defaults off.
- Password-manager applications are blocked by default.
- Login, payment, authentication and private-browsing contexts are blocked when detected.
- Windows UI Automation password elements are excluded.
- Paths, email addresses, long numbers and secret-like lines are filtered.
- Screenshots are held in memory and are not saved to disk by this implementation.
- Active-window capture rechecks the foreground process before collecting content.
- Private/pause mode, sleep mode and screen-awareness settings stop capture.

## Data flow

```text
Foreground window
       ↓
Application/title preflight and block list
       ↓
Windows UI Automation visible text
       ↓
Local privacy sanitizer
       ↓
Local context summary
       ↓
Optional image capture in memory
       ↓
Optional text/vision AI route with explicit permissions
       ↓
Weighted Companion scheduler
       ↓
Existing animation + queued Companion speech
```

## Provider support

AI requests may now include validated PNG/JPEG image attachments. Provider payload support is added for:

- OpenAI-compatible image URL content blocks
- Anthropic base64 image source blocks
- Google Gemini inline image data
- Simple JSON custom providers

A provider must be marked with the `vision` capability before Desktop Buddy routes an image to it.

## Deliberately not claimed complete

This increment does not claim:

- hidden-window or background-application surveillance;
- unrestricted continuous video capture;
- guaranteed OCR of every canvas, game, protected video or custom-rendered control;
- reading password fields or concealed information;
- automatic clicking or desktop control;
- Windows notification-history capture;
- Downloads-folder completion observation;
- full Epsilon production completion.

Those remain separate work. Desktop action belongs to Zeta, not this awareness increment.
