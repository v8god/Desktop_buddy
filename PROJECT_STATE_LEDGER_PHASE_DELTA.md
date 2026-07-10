# Desktop Buddy State Ledger — Provider Retry and Phase Delta

Current implementation point: Phase Delta security foundation, after Alpha and Gamma.

## Provider Retry

- simulation Retry, Resume, and Approval continue through their simulation executors;
- conversation-provider Retry uses a separate registered executor;
- new provider tasks persist the normalized AI request for exact replay;
- legacy provider cards reconstruct a safe retry request from their saved prompt;
- queued replayable tasks recover after restart;
- tasks with no executor now show a clear error and remain failed instead of misleadingly staying queued;
- provider retry results appear in the task result summary and are not automatically spoken.

## Phase Delta

- capability permission policy service;
- session-scoped grants and revocation;
- deny boundary for unrestricted secrets/network;
- approval-required boundary for side-effecting tools;
- agent runtime permission enforcement;
- security audit events;
- emergency stop, cancel-all, block-new-runs, and reset;
- Alpha/Gamma validators updated for the security dependency.

No screen, browser, shell, file, input, email, or calendar tool is enabled by this foundation alone.
