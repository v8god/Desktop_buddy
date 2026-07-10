import type { AgentExecutionPlan, AgentPlanStep } from "./AgentPlanningTypes";

export interface TaskDecompositionInput {
  readonly id?: string;
  readonly title: string;
  readonly description?: string;
  readonly steps: readonly Omit<AgentPlanStep, "id">[];
  readonly maximumParallelism?: number;
  readonly celebrateOnComplete?: boolean;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

/**
 * Creates and validates explicit plans. This phase does not allow an LLM to
 * invent executable tools; future planners must first produce this bounded form.
 */
export class DeterministicTaskDecomposer {
  create(input: TaskDecompositionInput): AgentExecutionPlan {
    const planId = input.id?.trim() || createId("plan");
    const steps = input.steps.map((step, index) => ({
      ...step,
      id: `${planId}:step-${index + 1}`,
      dependsOn: [...(step.dependsOn ?? [])],
      requiredCapabilities: [...step.requiredCapabilities],
    }));
    const plan: AgentExecutionPlan = {
      id: planId,
      title: input.title.trim() || "Untitled agent plan",
      description: input.description?.trim(),
      steps,
      maximumParallelism: Math.max(1, Math.min(8, input.maximumParallelism ?? 2)),
      celebrateOnComplete: input.celebrateOnComplete === true,
      metadata: input.metadata,
    };
    validatePlan(plan);
    return plan;
  }
}

export function validatePlan(plan: AgentExecutionPlan): void {
  if (!plan.id.trim()) throw new Error("Agent plan requires an id.");
  if (!plan.title.trim()) throw new Error("Agent plan requires a title.");
  if (plan.steps.length === 0) throw new Error("Agent plan requires at least one step.");
  const ids = new Set<string>();
  for (const step of plan.steps) {
    if (!step.id.trim()) throw new Error("Agent plan step requires an id.");
    if (ids.has(step.id)) throw new Error(`Duplicate agent plan step: ${step.id}`);
    ids.add(step.id);
    if (step.requiredCapabilities.length === 0) {
      throw new Error(`Agent plan step ${step.id} requires at least one capability.`);
    }
  }
  for (const step of plan.steps) {
    for (const dependency of step.dependsOn ?? []) {
      if (!ids.has(dependency)) throw new Error(`Step ${step.id} depends on unknown step ${dependency}.`);
      if (dependency === step.id) throw new Error(`Step ${step.id} cannot depend on itself.`);
    }
  }
  detectCycle(plan);
}

function detectCycle(plan: AgentExecutionPlan): void {
  const steps = new Map(plan.steps.map(step => [step.id, step]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string) => {
    if (visited.has(id)) return;
    if (visiting.has(id)) throw new Error(`Agent plan dependency cycle includes ${id}.`);
    visiting.add(id);
    for (const dependency of steps.get(id)?.dependsOn ?? []) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  };
  for (const step of plan.steps) visit(step.id);
}

function createId(prefix: string): string {
  try { return `${prefix}-${crypto.randomUUID()}`; }
  catch { return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
}
