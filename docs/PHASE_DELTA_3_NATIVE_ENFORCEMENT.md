# Phase Delta.3 — Native Security Enforcement

Phase Delta.3 moves the security boundaries introduced in Delta.1 and Delta.2 into the Tauri backend. It deliberately does not provide an unrestricted terminal, browser controller, screen reader, or file-control agent. Those tools begin in Phase Epsilon and must call these native boundaries.

## 1. Backend-persisted security audit

Security events are stored in SQLite at:

```text
<Tauri app data>/security/desktop-buddy-security.sqlite3
```

The audit table uses an auto-incrementing sequence, preserving an ordered history across WebView reloads and application restarts. The frontend keeps a local fallback for browser-only development, but the Tauri desktop build treats the native database as the source of truth.

Recorded events include permission decisions, emergency-stop changes, restricted-process start/finish/cancellation, prompt-injection detections, policy changes, and agent-run outcomes. Audit records contain labels and results, not credential values.

## 2. Backend-persisted emergency stop

Emergency-stop state is stored in the same native security database. Engaging it:

- blocks new restricted processes;
- cancels active native restricted processes;
- cancels Alpha/Gamma agent runs through the frontend security gate;
- persists across restart until manually reset;
- writes an ordered audit event;
- emits a Tauri event so the Security panel updates immediately.

It can be engaged through:

- the Security panel;
- the system tray;
- global `Ctrl+Shift+F12` while Desktop Buddy is running.

The tray also provides a Reset Emergency Stop action.

## 3. Native folder and domain scopes

The Security panel can open a native folder picker. The selected folder is canonicalized before the process adapter accepts it.

Domain input is normalized by the backend. It removes scheme, path, user information and numeric port, then validates DNS-style labels. A domain grant remains distinct from an unrelated domain.

## 4. Task-bound and expiring permission grants

Temporary permissions support:

- `once` — one matching retry, expiring after five minutes;
- `task` — the matching run only, expiring after thirty minutes or when the run finishes;
- `session` — the same agent/capability/scope during the app session, expiring after eight hours.

Pending approval cards expire after ten minutes. Completing or cancelling a run removes task-bound permissions and pending requests for that run.

## 5. Restricted native process boundary

The native adapter never invokes a command shell. It uses executable plus argument arrays and clears the inherited environment before copying a small safe subset.

Current executable profiles are deliberately conservative:

- Node.js — version inspection or an approved `.js`, `.mjs`, or `.cjs` script inside an approved folder;
- Python — version inspection or an approved `.py` script inside an approved folder;
- Git — read-only inspection commands such as status, diff, log, show and rev-parse;
- Cargo — version or metadata inspection;
- rustc — version inspection.

It rejects:

- arbitrary executable paths;
- unknown executables;
- shell operators;
- Node inline evaluation/preload flags;
- Python inline/module/stdin execution;
- working directories outside approved folder scopes;
- script paths outside approved folder scopes;
- excessive arguments;
- excessive runtime;
- process output above the configured capture limit.

The adapter captures stdout and stderr, supports polling and cancellation, kills the process tree on Windows, and writes native audit records. This is a secure enforcement foundation, not the final Terminal Agent.

## 6. Content provenance and trust labels

External content entering an agent request receives provenance metadata:

- source label;
- trust level;
- optional URI/domain;
- connector identity;
- capture time.

Trust levels are:

- trusted local;
- user provided;
- authenticated connector;
- external untrusted;
- unknown.

External-untrusted and unknown material is wrapped as data and cannot become a higher-priority instruction. Prompt-injection signals are recorded in the audit with their provenance.

## 7. Phase boundary

Delta.3 does not add an unrestricted terminal. Phase Epsilon will add explicit computer, browser, file and terminal tools that must use:

- Delta permission evaluation;
- exact path/domain/command scopes;
- native process enforcement;
- persistent audit;
- emergency-stop cancellation;
- untrusted-content provenance.
