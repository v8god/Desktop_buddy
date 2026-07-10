# Phase Gamma — Planning and Multi-Agent Runtime

Phase Gamma builds on the Phase Alpha connector socket. It does not grant new operating-system permissions or create uncontrolled autonomous agents.

## Implemented foundation

### Bounded execution plans

`AgentExecutionPlan` contains explicit steps with:

- stable IDs;
- title and description;
- input;
- required capabilities;
- dependency IDs;
- optional preferred agent;
- optional/required status;
- maximum attempts;
- timeout;
- metadata.

Plans reject duplicate IDs, missing dependencies, self-dependencies, and dependency cycles.

### Capability router

`AgentCapabilityRouter` ranks registered connectors by:

- required capability coverage;
- health status;
- current connector load;
- concurrency limit;
- preferred-agent hint;
- streaming/cancellation support.

Unavailable, misconfigured, busy, excluded, or incapable connectors are rejected with reasons.

### Recovery policy

`AgentRecoveryPolicy` can:

- retry the same connector;
- try a different compatible connector;
- continue after an optional step fails;
- fail the overall plan.

Only retryable failures receive automatic retry/fallback. Attempts and delays are bounded.

### Multi-agent coordinator

`MultiAgentCoordinator`:

- validates the plan;
- creates one persistent parent task;
- executes dependency-ready steps in bounded parallel waves;
- routes each step through registered Phase Alpha connectors;
- creates persistent subtasks through `AgentTaskBridge`;
- passes completed dependency outputs into downstream step context;
- propagates cancellation;
- aggregates artifacts/results;
- completes or fails the parent task.

No connector writes directly to SQLite or bypasses the capability/configuration boundary.

### Deterministic decomposer

`DeterministicTaskDecomposer` creates the bounded plan format from explicit application input. A later AI planner may propose this format, but it will still require validation before execution.

## Implemented files

- `src/agents/planning/AgentPlanningTypes.ts`
- `src/agents/planning/AgentCapabilityRouter.ts`
- `src/agents/planning/AgentRecoveryPolicy.ts`
- `src/agents/planning/DeterministicTaskDecomposer.ts`
- `src/agents/planning/MultiAgentCoordinator.ts`
- `src/agents/testing/MultiAgentCoordinatorSelfTest.ts`

The coordinator is exposed as `agentSystem.coordinator` by `src/agents/createAgentSystem.ts`.

## Current boundary

Phase Gamma currently provides the runtime and deterministic self-test. It does not yet include:

- unrestricted LLM-created execution plans;
- computer/browser/file/shell tools;
- dynamic third-party agent installation;
- permission bypasses;
- external ChatGPT/Claude screen monitoring;
- unsupervised background autonomy.

Those require Phase Delta permissions/sandboxing and Phase Epsilon computer/application tools.
