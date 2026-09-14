import { FunctionAgentConnector } from "../connectors/FunctionAgentConnector";
import { InMemoryAgentSecretStore } from "../config/AgentConfigurationBoundary";
import { createAgentSystem } from "../createAgentSystem";
import type { AgentStreamEvent } from "../models/AgentTypes";
import { DeterministicTaskDecomposer } from "../planning/DeterministicTaskDecomposer";

export async function runMultiAgentCoordinatorSelfTest(): Promise<{
  readonly status: string;
  readonly steps: readonly string[];
  readonly checks: readonly string[];
}> {
  const taskPort = new InMemoryTaskPort();
  const system = createAgentSystem(new InMemoryAgentSecretStore(), taskPort);
  const events: string[] = [];
  const checks: string[] = [];

  system.register(new FunctionAgentConnector({
    id: "gamma.researcher",
    label: "Gamma Researcher",
    version: "1.0.0",
    description: "Deterministic research test connector.",
    executionMode: "in-process",
    isolation: "trusted-in-process",
    capabilities: [{ id: "research.summary", label: "Research", description: "Produces a summary.", supportsStreaming: true }],
    maximumConcurrency: 1,
  }, async function* (_request, context) {
    events.push("research");
    yield { type: "progress", runId: context.runId, at: Date.now(), progress: 50, step: "Researching" };
    yield { type: "completed", runId: context.runId, at: Date.now(), summary: "Research complete", output: { facts: 3 } };
  }));

  system.register(new FunctionAgentConnector({
    id: "gamma.writer",
    label: "Gamma Writer",
    version: "1.0.0",
    description: "Deterministic writing test connector.",
    executionMode: "in-process",
    isolation: "trusted-in-process",
    capabilities: [{ id: "writing.draft", label: "Write", description: "Produces a draft." }],
  }, async function* (_request, context) {
    events.push("write");
    yield { type: "completed", runId: context.runId, at: Date.now(), summary: "Draft complete" };
  }));

  const decomposer = new DeterministicTaskDecomposer();
  const plan = decomposer.create({
    id: "gamma-self-test",
    title: "Gamma self-test",
    steps: [
      {
        title: "Research",
        description: "Collect facts",
        input: "topic",
        requiredCapabilities: ["research.summary"],
      },
      {
        title: "Write",
        description: "Write from research",
        input: "facts",
        requiredCapabilities: ["writing.draft"],
        dependsOn: ["gamma-self-test:step-1"],
      },
    ],
  });
  const result = await system.coordinator.execute(plan).result;
  assert(result.status === "completed", "Coordinator did not complete the plan.");
  assert(events.join(",") === "research,write", "Dependency execution order was incorrect.");
  assert(result.steps.every(step => step.status === "completed"), "A required plan step failed.");
  checks.push("dependency-order", "capability-routing", "task-bridge", "plan-completion");

  let cycleRejected = false;
  try {
    decomposer.create({
      id: "cycle-test",
      title: "Cycle",
      steps: [
        { title: "A", description: "A", input: null, requiredCapabilities: ["research.summary"], dependsOn: ["cycle-test:step-2"] },
        { title: "B", description: "B", input: null, requiredCapabilities: ["writing.draft"], dependsOn: ["cycle-test:step-1"] },
      ],
    });
  } catch { cycleRejected = true; }
  assert(cycleRejected, "Dependency cycle was not rejected.");
  checks.push("cycle-rejection");

  return { status: result.status, steps: events, checks };
}

interface StoredTask {
  id: string;
  status: string;
  title: string;
}

class InMemoryTaskPort {
  private tasks: StoredTask[] = [];
  getSnapshot() {
    return {
      initialized: true,
      loading: false,
      tasks: this.tasks.map(task => ({
        id: task.id, title: task.title, description: "", source: "test", agentId: null, agentLabel: null,
        status: task.status, progress: 0, currentStep: null, priority: "normal", parentId: null,
        createdAt: 0, startedAt: null, completedAt: null, updatedAt: 0, errorCode: null,
        errorMessage: null, resultSummary: null, metadataJson: "{}",
      })) as never[],
      events: [],
      stats: { total: this.tasks.length, active: 0, waiting: 0, completed: 0, failed: 0, cancelled: 0 },
      databasePath: "memory",
      error: null,
      lastEvent: null,
    };
  }
  async create(input: { title: string }) {
    const task = {
      id: `task-${this.tasks.length + 1}`, title: input.title, description: "", source: "test", agentId: null,
      agentLabel: null, status: "created", progress: 0, currentStep: null, priority: "normal", parentId: null,
      createdAt: Date.now(), startedAt: null, completedAt: null, updatedAt: Date.now(), errorCode: null,
      errorMessage: null, resultSummary: null, metadataJson: "{}",
    } as const;
    this.tasks.push({ id: task.id, title: task.title, status: task.status });
    return task as never;
  }
  async transition(id: string, status: string) {
    const task = this.tasks.find(item => item.id === id);
    if (task) task.status = status;
    return {
      id, title: task?.title ?? "task", description: "", source: "test", agentId: null, agentLabel: null,
      status, progress: 0, currentStep: null, priority: "normal", parentId: null, createdAt: 0,
      startedAt: null, completedAt: null, updatedAt: Date.now(), errorCode: null, errorMessage: null,
      resultSummary: null, metadataJson: "{}",
    } as never;
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
