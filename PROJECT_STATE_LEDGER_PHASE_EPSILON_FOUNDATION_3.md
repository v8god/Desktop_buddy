# Project State Ledger — Phase Epsilon Foundation 3

## Implemented

- Model-aware Companion role catalog.
- Feminine and masculine role sets plus manual catalog override.
- Role context integrated into normal AI conversation and proactive contextual AI wording.
- Role-aware local event wording.
- Safe boundaries for romantic-style presets.
- Active-window understanding preferences and live status UI.
- On-demand, sampled and active observation modes.
- Native Windows foreground-window accessibility reading.
- Optional in-memory foreground-window PNG capture.
- Sensitive application/title/text blocking.
- User-maintained blocked-application list.
- Local-first context summaries.
- Optional AI screen text analysis.
- Separate explicit image-sharing permission.
- Separate screen-analysis hourly budget.
- Image-capable provider request types and Rust payload conversion.
- Vision-capability provider setting.
- Existing cooldown, weighted scheduling, voice priority and reaction bridge retained.

## Defaults

- Companion role catalog follows active model.
- Role preset is Standard companion.
- Active-window understanding is On demand.
- Local accessibility text is enabled.
- AI screen analysis is disabled.
- AI image sharing is disabled.
- Sensitive-screen blocking is enabled.
- Default block list contains common password managers.

## Safety and privacy notes

The sensitive-screen detector is a defense-in-depth filter, not a mathematical guarantee. Applications can render content in ways Windows accessibility APIs cannot classify. Users should keep image sharing disabled for confidential work and add sensitive applications to the block list.

No screenshot persistence or screenshot-history database is added by this phase.

## Deferred

- Real Windows notification event observation.
- Downloads-folder completion observation.
- More advanced local OCR for non-accessible text.
- Direct low-level Live2D eye/head parameter choreography beyond the existing reaction bridge.
- Automatic visual desktop actions; these belong to Zeta.
- Plugin system and production/mobile work.
