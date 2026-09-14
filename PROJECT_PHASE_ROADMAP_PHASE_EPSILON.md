# Phase Epsilon Roadmap

## Preservation contract
Phase Epsilon extends the existing Phase 1–8, Alpha, Beta, Gamma and Delta systems. It does not replace tray-only behavior, cursor following, dragging, typing reactions, voice, memory, tasks, personality, AI providers, security approvals or agent foundations.

## Foundation 1 — implemented by this patch
- Read-only Windows foreground application/window snapshot.
- Application classification.
- Battery percentage and AC/charging state.
- Wi-Fi connected state and local SSID lookup.
- Reuse of existing idle and keyboard monitors; no key text is captured.
- New Companion radial action and Companion settings panel.
- Persistent settings for frequency, idle timer, hourly cap, relationship style, levels, awareness, privacy, silent hours and sleep mode.
- Context detector, weighted event scheduler, local event library and cooldown system.
- Coordinated local reaction package: emotion, animation state, expression label, voice-style label, eye movement and head movement.
- Silent visual reactions.
- Compile/build completion bridge from the existing task system.
- Test-event controls and validators.

## Deliberately deferred Epsilon increments
- OS-wide notification-history observation. Foundation 1 only consumes Desktop Buddy’s own notification/task events.
- Download-directory observation (already marked “later” in the requested roadmap).
- Provider-backed AI context wording with token budgets and privacy redaction.
- Phase 8 relationship-memory retrieval with relevance/confidence gates.
- Direct proactive speech output. Foundation 1 displays local comments using the existing overlay toast and uses the existing animation scheduler; it does not misuse the conversational AI input path as speech.
- Rich eye/head parameter actuation beyond the existing supported animation states.

These deferred items must be added in later Epsilon patches and must not be reported as complete yet.
