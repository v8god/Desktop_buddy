# Desktop Buddy Roadmap — Phase Delta Started

## Completed

- Phases 1–8: desktop character, animation, voice, conversation, personality, memory, and task monitor.
- Phase Alpha: provider-neutral agent connector foundation.
- Phase Gamma: capability routing, dependency plans, multi-agent delegation, bounded recovery, and task bridging.
- Provider Retry hotfix: failed conversation-provider cards now own replay executors rather than becoming permanently queued.

## Current

### Phase Delta — Security and permission boundary

Implemented foundation:

- capability policy evaluation;
- allow / approval-required / deny decisions;
- scoped session grants;
- unrestricted secret-access denial;
- agent-run audit events;
- emergency stop that cancels active runs and blocks new runs;
- integration with the Alpha connector runtime and Gamma coordinator.

Next Delta increments:

- visible permission approval panel;
- persistent audit database/viewer;
- per-agent and per-tool path/domain scopes;
- one-time, session, and permanent grants;
- sandbox process adapter;
- prompt-injection and untrusted-content boundary;
- global emergency-stop UI and keyboard shortcut.

## Later

- Phase Epsilon: screen, browser, files, shell, input, and application control through Delta permissions.
- Phase Zeta: external integrations, background execution, scheduling, and encrypted sync.
- Phase Eta: plugin SDK and signed packages.
- Phase 9: production hardening and release.
