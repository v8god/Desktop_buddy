# Desktop Buddy Cursor Runtime Reliability Patch

- catches `cursorPosition()` and geometry failures inside the polling loop;
- removes the unhandled-promise path reported at `GlobalCursorTracker.ts`;
- adds bounded retry backoff and throttled warnings;
- periodically refreshes window geometry;
- ignores stale results after WebView reload or component disposal;
- adds `pagehide` and `beforeunload` cleanup;
- keeps cursor-follow enabled after a transient native failure;
- documents benign Tauri callback-id warnings during development hot reload;
- preserves all Phase Alpha, Gamma, Delta, provider Retry, memory, voice, animation, personality, and task functionality.

# Cursor Silent Retry + Phase Delta.1 Controls

- cursor retry/recovery output is developer-only `console.debug` and absent in production;
- adds a first-class Security radial action and panel;
- adds visible pending agent permission approvals;
- adds session approval, denial, and grant revocation;
- persists capability policy decisions;
- hard-locks unrestricted secret and network access to Deny;
- adds persistent security audit viewer;
- adds persistent emergency stop with manual reset;
- connects visible controls to the same Agent System runtime used by Alpha/Gamma;
- includes a harmless permission-prompt test that does not execute a tool;
- preserves existing cursor-follow, drag, voice, personality, memory, tasks, Alpha, Gamma, and provider retry behavior.

## Phase Delta.2

- Added Allow once and scoped Allow for session permission grants.
- Added path, domain, command, and window permission scopes.
- Added individual grant revocation and temporary-grant visibility.
- Added prompt-injection/untrusted-content inspection and safe data wrapping.
- Added a sandbox process-policy boundary; no command is executed by its UI test.
- Added safe in-app tests for the Alpha runtime and Delta boundaries.
- Added focused-WebView Ctrl+Shift+F12 emergency stop.
- Preserved silent cursor retry and every earlier feature.

## Phase Delta.3 native enforcement

- added backend SQLite security audit with monotonic sequence numbers;
- added backend-persisted emergency-stop state;
- added global Ctrl+Shift+F12 and tray emergency controls;
- added native folder picker and backend domain normalization;
- added once/task/session grant expiry and run cleanup;
- added restricted no-shell process start/poll/cancel/list commands;
- added executable, argument, environment, path, timeout and output limits;
- blocked inline Node/Python evaluation and destructive/unsupported command profiles;
- added process-tree cancellation and native process audit;
- added external-content provenance and document trust labels;
- added live native-audit refresh in the Security panel;
- added direct native process/folder/domain tests;
- added Phase Delta.3 validator and acceptance documentation.
