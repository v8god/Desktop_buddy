# Desktop Buddy State Ledger — Delta.1 Controls

## Cursor

- cursor-follow is currently working;
- transient native cursor failures retry automatically;
- production users see no retry message;
- development builds may log throttled debug details;
- stale results after reload are ignored.

## Security UI

- Security is a top-level radial action;
- permission policies persist locally;
- Ask requests appear as pending approval cards;
- session approvals are scoped and revocable;
- critical secret/unrestricted-network capabilities remain hard-denied;
- audit events persist locally;
- emergency stop persists across restart until reset;
- emergency stop cancels and blocks Alpha/Gamma agent-runtime runs.

## Boundary

Basic provider conversation is not yet executed through the agent connector runtime, so the emergency stop does not mute ordinary conversation/TTS. Phase Epsilon side-effecting tools must use the guarded agent runtime.
