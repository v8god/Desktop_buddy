# Phase Delta — Permission, Audit, and Emergency-Stop Foundation

Phase Delta begins the security boundary required before screen, browser, shell, file, input, email, calendar, and other side-effecting agents are introduced.

## Capability policies

Every requested agent capability is evaluated before a run begins.

Default low-risk capabilities such as `text`, `analysis`, and `writing` are allowed inside the current connector boundary. High-risk capabilities such as `shell-execute`, `filesystem-write`, `browser-control`, `screen-capture`, `keyboard-control`, `mouse-control`, `email-send`, and `calendar-write` require approval. Unrestricted secret and network access are denied.

Policies may be changed programmatically, and approval can be granted for the current session to a specific agent and capability. Grants are revocable and never expose the global secret store.

## Runtime enforcement

`AgentConnectorRuntime.start()` now evaluates the registered connector, isolation level, execution mode, and requested capabilities before creating a run.

Possible results:

- `allow`: the run starts normally;
- `ask`: an `AgentPermissionRequiredError` is raised for a later approval UI;
- `deny`: the run is rejected.

The existing Alpha configuration and secret-reference boundary remains in force after permission approval.

## Security audit

The security foundation records bounded in-memory audit events for:

- permission decisions;
- agent run start and finish;
- denied or approval-required requests;
- emergency-stop actions.

No API keys or credential values are included in audit events.

## Emergency stop

The Agent System exposes an emergency-stop service. Engaging it:

1. cancels every active agent run;
2. blocks new runs;
3. records an audit event.

Resetting it permits safe runs again. A visible global emergency-stop UI and persistent audit viewer are later Delta increments; the runtime boundary is implemented now.

## Current boundary

Phase Delta does not yet grant screen, browser, shell, file, keyboard, mouse, email, or calendar control. It creates the permission and cancellation boundary those future tools must pass through.

## Delta.1 visible controls implemented

The runtime foundation now has a first-class Security panel with persistent policies, pending approval cards, session-grant revocation, a persistent audit viewer, and an emergency-stop/reset control connected to the same Agent System runtime. See `docs/PHASE_DELTA_VISIBLE_CONTROLS.md`.
