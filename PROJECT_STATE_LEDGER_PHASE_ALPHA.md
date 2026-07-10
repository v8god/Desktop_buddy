# Desktop Buddy Project State — Phase Alpha

Current implementation point: provider-neutral agent connector foundation implemented and self-tested.

## Visual correction

- Original listening/speaking animation appearance retained.
- `VOICE_INDICATOR_GAP` is 5 px.
- Original scale range `0.78–1.08` restored.
- Indicator remains anchored above rendered model bounds.
- Overlay `topHeadroom` reduced from 52 to 42 px.

## Phase Alpha modules

- `src/agents/models/AgentTypes.ts`
- `src/agents/config/AgentConfigurationBoundary.ts`
- `src/agents/runtime/AgentRegistry.ts`
- `src/agents/runtime/AsyncEventQueue.ts`
- `src/agents/runtime/AgentConnectorRuntime.ts`
- `src/agents/runtime/AgentTaskBridge.ts`
- `src/agents/connectors/FunctionAgentConnector.ts`
- `src/agents/connectors/EchoAgentConnector.ts`
- `src/agents/createAgentSystem.ts`
- `src/agents/testing/AgentConnectorSelfTest.ts`
- `src/agents/index.ts`

## Current boundary

The connector contract is frontend/provider-neutral and has no direct React, Live2D, animation, SQLite-command or Tauri dependency. Real remote/local agents will need connector implementations and later permission/sandbox enforcement.
