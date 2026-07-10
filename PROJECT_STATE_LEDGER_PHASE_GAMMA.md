# Desktop Buddy State Ledger — Cursor/Drag Restoration + Phase Gamma

## Source baseline

Based on the complete Phase Alpha + clean response-routing source snapshot dated 4 July 2026. Every previously captured source file remains present.

## Restored behavior

- global cursor following uses world-space Live2D focus mapping;
- cursor following remains active through expressions, voice, typing, reactions and drag;
- continuous drag wobble now runs for duration-less drag state;
- gentle release plays a settling shake;
- fast release selects the existing throw and landing path;
- window position persistence remains unchanged.

## Phase Gamma state

- validated dependency-aware plans;
- capability/health/load agent routing;
- bounded parallel execution;
- persistent parent task and agent subtasks;
- dependency output propagation;
- retryable same-agent retry;
- compatible-agent fallback;
- optional-step continuation;
- cancellation propagation;
- cycle detection;
- deterministic runtime self-test.

## Next gate

Run all validators, `npm run build`, `cargo check`, cursor/drag visual acceptance, and Phase Gamma task acceptance before Phase Delta begins.

## Task executor continuation hotfix

Persistent simulation tasks now restart a real continuation executor after Approve, Retry, or Resume. Legacy tasks are detected from stable source/agent/title fields, fresh store state is read before every step, and queued tasks no longer remain inert after a status-only transition.
