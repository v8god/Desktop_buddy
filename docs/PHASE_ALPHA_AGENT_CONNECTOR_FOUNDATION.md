# Phase Alpha — Provider-Neutral Agent Connector Foundation

Phase Alpha is the reusable connection socket for future agents. It does not create a large autonomous-agent ecosystem yet. It establishes one tested contract so future local, remote, Tauri, HTTP, user-supplied and plugin agents can connect without coupling themselves to React, Live2D, provider keys, SQLite or the task UI.

## Architecture

```text
Future agent implementation
        ↓
AgentConnector interface
        ↓
AgentRegistry
        ↓
AgentConfigurationBoundary
        ↓
AgentConnectorRuntime
        ↓
Normalized AgentStreamEvent sequence
        ↓
AgentTaskBridge
        ↓
Existing persistent TaskService / Task Monitor
```

## Connector manifest

Every connector declares:

- stable agent id and semantic version;
- label and description;
- capabilities;
- execution mode;
- isolation expectation;
- public configuration fields;
- secret-reference fields;
- maximum concurrency;
- default timeout;
- streaming/cancellation support.

The manifest is validated when registered. Duplicate ids, duplicate capabilities, malformed versions and zero-concurrency agents are rejected.

## Capability boundary

An execution request lists required capabilities. The runtime refuses the request before execution if the selected agent does not declare every required capability.

Example capabilities may later include:

```text
text.generate
research.web
file.read
file.write
browser.navigate
application.observe
code.execute
calendar.read
email.send
```

Declaring a capability does not itself grant OS permission. Phase Delta will add the permission and sandbox policy above this contract.

## Configuration and authentication boundary

`AgentConfigurationBoundary` separates:

- ordinary public configuration;
- references to secrets;
- actual secret storage.

Connectors receive only a scoped secret accessor for secret fields declared in their own manifest. They cannot enumerate the global credential store or read another agent’s secrets.

The included `InMemoryAgentSecretStore` exists only for self-tests and development. Real connectors should use a future adapter to the existing Tauri credential backend; actual keys must not be moved into React state or source files.

## Registry

`AgentRegistry` supports:

- registration and replacement;
- clean unregistration/disposal;
- manifest validation;
- listing;
- capability lookup;
- stored health reports;
- duplicate protection.

A future agent can be registered with one connector object rather than editing the Live2D, conversation, memory or task implementations.

## Runtime isolation

`AgentConnectorRuntime` provides:

- one run id per execution;
- timeout limits;
- cancellation through `AbortController`;
- maximum connector concurrency;
- normalized event ordering;
- output-size sanitation;
- health checks;
- active-run snapshots;
- typed runtime events;
- terminal result normalization;
- cleanup after success, failure or cancellation.

Execution modes and isolation levels are part of the manifest now. Actual restricted-process and sandbox enforcement will be implemented in Phase Delta/Tauri backend work; Phase Alpha prevents future connectors from inventing incompatible contracts in the meantime.

## Normalized event stream

Connectors emit one common stream:

```text
accepted
started
progress
message
artifact
waiting-for-user
heartbeat
completed | failed | cancelled
```

The runtime guarantees a normalized accepted/start/terminal sequence even when a connector omits one of those events.

## Task integration

`AgentTaskBridge` converts normalized agent events into the existing persistent Phase 8 task state machine. Agents never write the task SQLite database directly and never import the React task panel.

The bridge maps:

- accepted → queued;
- started/progress/message/artifact → running;
- waiting-for-user → approval state;
- completed → completed result;
- failed → classified failure path;
- cancelled → cancelled.

## Easy future registration

For a small in-process agent:

```ts
const connector = new FunctionAgentConnector(manifest, async function* (request, context) {
  yield { type: "started", runId: context.runId, at: Date.now() };
  yield { type: "progress", runId: context.runId, at: Date.now(), progress: 50 };
  yield {
    type: "completed",
    runId: context.runId,
    at: Date.now(),
    summary: "Finished",
    output: { request: request.input },
  };
});

agentSystem.register(connector);
```

Remote and Tauri connectors will implement the same `AgentConnector` interface.

## Self-test coverage

The Phase Alpha self-test verifies:

- duplicate registration rejection;
- health checks;
- capability lookup;
- normalized streaming order;
- unsupported capability rejection;
- required secret-reference validation;
- scoped secret access;
- concurrency rejection;
- cancellation normalization;
- clean unregistration/disposal.

## Deliberate boundaries

Phase Alpha does not yet provide:

- autonomous planning or delegation;
- dynamic agent creation;
- computer/browser/screen tools;
- unrestricted shell or file access;
- plugin installation;
- production secret-store adapter;
- process sandbox enforcement;
- agent marketplace.

Those build on this foundation in later phases instead of bypassing it.
