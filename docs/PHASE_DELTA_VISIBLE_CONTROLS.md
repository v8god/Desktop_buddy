# Phase Delta.1 — Visible Permission, Audit, and Emergency Controls

This increment makes the Phase Delta runtime boundary visible and usable before Phase Epsilon introduces screen, browser, file, shell, keyboard, mouse, email, and calendar tools.

## Security tab

The character radial menu now includes a dedicated `Security` action. The panel is separate from Settings and contains:

- emergency-stop state and reset control;
- active agent-run count;
- pending permission requests;
- session-grant count;
- capability policies;
- persistent security audit events;
- a safe permission-prompt test.

## Permission decisions

Each declared capability has one of three decisions:

- `Allow` — the connector may start automatically;
- `Ask` — the request is queued for visible approval;
- `Deny` — the request is blocked.

Policy choices persist locally. Temporary approvals are scoped to one agent and capability for the current application session and may be revoked at any time.

`secret-read` and `network-unrestricted` are hard-denied. Their UI controls are locked and service-level enforcement prevents an old persisted preference from changing them to Allow.

## Pending approval flow

When an agent requests an `Ask` capability, the security gate records a pending request. The Security tab supports:

- Allow for session;
- Deny;
- retrying the blocked task after approval.

The `Test approval` button creates a harmless shell-execute permission request. It never executes a shell command.

## Emergency stop

Engaging the emergency stop:

1. cancels active connector runs;
2. blocks new connector runs;
3. persists the blocked state across restart;
4. records an audit event.

The user must manually reset it before agent execution resumes. Ordinary voice conversation is not currently routed through the agent connector runtime, so this control targets Alpha/Gamma agent runs rather than the basic chat/TTS path.

## Audit

Audit events persist locally and record:

- permission evaluations;
- approvals and denials;
- policy changes;
- session-grant revocation;
- agent-run start and finish;
- emergency-stop engagement and reset.

Secret values are not included.

## Cursor retry visibility

The cursor tracker continues using bounded silent retry. In production builds no cursor-recovery message is shown to the user and no warning is written. Development builds may use `console.debug` so a developer can diagnose transient native failures without exposing them in the user interface.

## Remaining Delta work

Before Phase Epsilon tools are enabled, Delta still needs:

- path-scoped filesystem approvals;
- domain-scoped browser/network approvals;
- one-time grants distinct from session grants;
- sandbox/process adapters;
- untrusted-content and prompt-injection boundaries;
- a global emergency shortcut outside the panel.
