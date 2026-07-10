# Desktop Buddy State Ledger — Delta.1 Controls

## Cursor state

- cursor-follow works normally;
- native failures retry with bounded backoff;
- production users see no retry message;
- development builds may show throttled `console.debug` diagnostics;
- stale post-reload results are ignored.

## Security state

- Security is a top-level radial action;
- permission policies, audit events, and emergency state persist locally;
- Ask capabilities create pending approval cards;
- temporary session grants are scoped and revocable;
- unrestricted secret/network capabilities remain hard-denied;
- emergency stop cancels and blocks Agent System runs until reset.

## Current phase status

Delta.1 visible controls are implemented. Remaining Delta scope controls and sandbox boundaries must be completed before Phase Epsilon tools are enabled.
