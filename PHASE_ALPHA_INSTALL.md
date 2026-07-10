# Voice Indicator 5 px Hotfix + Phase Alpha Installation

This cumulative source patch includes:

- the separate Personality tab;
- restored original listening/speaking indicator appearance;
- a 5 px gap immediately above the character’s rendered head/model bounds;
- reduced overlay headroom;
- the provider-neutral Phase Alpha agent connector foundation.

## Install

Close Desktop Buddy and stop `npm run tauri dev`.

Extract the cumulative archive into:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

Allow files and folders to merge and replace matching source files.

## Validate

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
```

```bat
node .\scripts\validate-personality-voice-ui.mjs
```

```bat
node .\scripts\validate-phase-alpha.mjs
```

The Phase Alpha validator compiles and executes the connector self-test through the project’s installed TypeScript compiler.

Then run:

```bat
npm run build
```

```bat
cargo check --manifest-path .\src-tauri\Cargo.toml
```

```bat
npm run tauri dev
```

Stop after the first error and preserve its complete output.

## Voice-indicator acceptance test

1. Start listening mode.
2. Confirm the original blue-bar/dot appearance is restored.
3. Confirm the lower edge of the indicator is approximately 5 px above the top of the rendered model.
4. Start thinking and speaking modes and confirm the same compact position is retained.
5. Confirm it never covers the eyes, forehead, mouth or expressions.
6. Resize/move the overlay and confirm it follows the model bounds.

## Phase Alpha acceptance test

The validator should report:

```text
Phase Alpha agent connector foundation validation passed.
```

Its runtime section verifies health, capability selection, normalized streaming, scoped credentials, concurrency, cancellation and unregistration.

No external agent is installed merely by applying this patch. Future agents must register an `AgentConnector` and must still pass later permission/sandbox policy.
