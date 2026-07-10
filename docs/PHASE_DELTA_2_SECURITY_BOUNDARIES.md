# Phase Delta.2 — Scoped Permissions and Security Boundaries

Phase Delta.2 extends the visible Delta controls with the boundaries required before Desktop Buddy can safely receive file, browser, shell, screen, keyboard, or mouse tools.

## Temporary permission lifetimes

Pending permission cards now support:

- **Allow once** — consumed by the next matching retry, then removed;
- **Allow for session** — available only until the app closes or the grant is revoked;
- **Deny** — removes the request without granting anything.

One-time and session grants are not persisted as permanent permissions.

## Explicit scopes

High-risk capabilities require an exact scope:

- filesystem read/write → path scope;
- browser control → domain scope;
- shell execution → command scope.

A grant for `example.com` may cover `docs.example.com`, but it does not cover `example.net`. A recursive path grant covers children below the approved folder, not unrelated locations.

## Untrusted-content guard

Content supplied by a web page, document, message, or external tool can contain instructions intended to override Desktop Buddy. The guard detects signals such as:

- ignoring previous instructions;
- requesting the system prompt;
- exfiltrating credentials;
- bypassing permissions;
- impersonating system/developer roles;
- asking an agent to run commands.

Detected content is wrapped as data and accompanied by a security instruction telling the agent not to follow instructions found inside it. The detection is audited without storing secret values.

## Sandboxed process boundary

No general process executor is enabled yet. Delta.2 supplies the policy boundary future adapters must pass before execution:

- executable allowlist;
- executable plus argument array rather than shell interpolation;
- no shell operators in arguments;
- working directory inside approved paths;
- no sensitive environment-variable access;
- bounded timeout;
- audited allow/deny result.

The Security panel sandbox test evaluates policy only; it executes nothing.

## Direct in-app tests

The Security tab includes:

- Run safe agent;
- Test scoped approval;
- Test injection guard;
- Test sandbox boundary.

These provide visible tests without CMD. The safe agent uses the Phase Alpha echo connector and normalized task/audit events. The other tests evaluate security policy without controlling the computer.

## Emergency shortcut

While the Desktop Buddy WebView is focused, `Ctrl+Shift+F12` engages emergency stop. It cancels active Alpha/Gamma agent runs and blocks new ones until reset from Security.

A true system-wide shortcut or tray action requires Tauri/backend changes and remains a later Delta increment.
