import type { TaskRecord } from "../../tasks/models/TaskTypes";
import type { AgentRunResult } from "../models/AgentTypes";
import type { AgentTaskServicePort } from "../runtime/AgentTaskBridge";
import { AgentTaskBridge } from "../runtime/AgentTaskBridge";
import type { AgentConnectorRuntime } from "../runtime/AgentConnectorRuntime";
import { AgentCapabilityRouter } from "./AgentCapabilityRouter";
import { AgentRecoveryPolicy } from "./AgentRecoveryPolicy";
import type {
  AgentExecutionPlan,
  AgentPlanExecutionHandle,
  AgentPlanResult,
  AgentPlanStep,
  AgentPlanStepResult,
} from "./AgentPlanningTypes";
import { validatePlan } from "./DeterministicTaskDecomposer";

interface StepExecutionState {
  readonly step: AgentPlanStep;
  result: AgentPlanStepResult | null;
}

export interface MultiAgentExecutionOptions {
  readonly signal?: AbortSignal;
}

/**
 * Executes a validated dependency graph through Phase Alpha connectors.
 * It routes by capability/health/load, creates persistent parent/subtasks,
 * retries only retryable failures, falls back to another connector, and
 * propagates cancellation without giving any connector extra permissions.
 */
export class MultiAgentCoordinator {
  private readonly router: AgentCapabilityRouter;
  private readonly recovery = new AgentRecoveryPolicy();

  constructor(
    private readonly runtime: AgentConnectorRuntime,
    private readonly bridge: AgentTaskBridge | null,
    private readonly tasks: AgentTaskServicePort | null,
  ) {
    this.router = new AgentCapabilityRouter(runtime);
  }

  execute(plan: AgentExecutionPlan, options: MultiAgentExecutionOptions = {}): AgentPlanExecutionHandle {
    validatePlan(plan);
    const controller = new AbortController();
    const externalAbort = () => controller.abort(options.signal?.reason ?? "External cancellation.");
    options.signal?.addEventListener("abort", externalAbort, { once: true });
    const result = this.executeInternal(plan, controller.signal).finally(() => {
      options.signal?.removeEventListener("abort", externalAbort);
    });
    return {
      planId: plan.id,
      result,
      cancel: reason => controller.abort(reason ?? "Plan cancelled by user."),
    };
  }

  private async executeInternal(plan: AgentExecutionPlan, signal: AbortSignal): Promise<AgentPlanResult> {
    const startedAt = Date.now();
    const states = new Map<string, StepExecutionState>(
      plan.steps.map(step => [step.id, { step, result: null }]),
    );
    const parentTask = await this.createParentTask(plan);
    await this.transitionParent(parentTask, "running", {
      progress: 1,
      currentStep: "Routing the first executable plan steps",
    });

    try {
      while ([...states.values()].some(state => state.result === null)) {
        if (signal.aborted) {
          const cancelled = this.cancelPending(states, String(signal.reason ?? "Plan cancelled."));
          await this.transitionParent(parentTask, "cancelled", { currentStep: "Plan cancelled" });
          return finishPlan(plan, "cancelled", cancelled, startedAt, "Plan cancelled.");
        }

        const pending = [...states.values()].filter(state => state.result === null);
        const blockedByFailure = pending.filter(state => hasFailedDependency(state.step, states));
        for (const state of blockedByFailure) {
          state.result = skippedResult(state.step, "A required dependency failed.");
        }

        const ready = [...states.values()]
          .filter(state => state.result === null && dependenciesCompleted(state.step, states))
          .slice(0, Math.max(1, plan.maximumParallelism ?? 2));

        if (ready.length === 0) {
          const remaining = [...states.values()].filter(state => state.result === null);
          if (remaining.length === 0) break;
          for (const state of remaining) {
            state.result = skippedResult(state.step, "No executable dependency path remained.");
          }
          break;
        }

        await Promise.all(ready.map(state => this.runStep(plan, parentTask, state, states, signal)));
        const completedCount = [...states.values()].filter(state => state.result !== null).length;
        await this.transitionParent(parentTask, "running", {
          progress: Math.max(1, Math.round((completedCount / plan.steps.length) * 95)),
          currentStep: `Completed ${completedCount} of ${plan.steps.length} plan steps`,
        });
      }

      const results = plan.steps.map(step => states.get(step.id)?.result ?? skippedResult(step, "Step produced no result."));
      const requiredFailure = results.find(result => {
        const step = states.get(result.stepId)?.step;
        return result.status === "failed" && step?.optional !== true;
      });
      if (requiredFailure) {
        await this.transitionParent(parentTask, "failed", {
          progress: progressFor(results),
          currentStep: `Plan failed at ${requiredFailure.stepId}`,
          errorCode: requiredFailure.errorCode ?? "plan-step-failed",
          errorMessage: requiredFailure.summary,
        });
        return finishPlan(plan, "failed", results, startedAt, requiredFailure.summary);
      }

      const summary = summarizeResults(plan, results);
      await this.transitionParent(parentTask, "completed", {
        progress: 100,
        currentStep: "All required plan steps completed",
        resultSummary: summary,
      });
      return finishPlan(plan, "completed", results, startedAt, summary);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      await this.transitionParent(parentTask, "failed", {
        currentStep: "Multi-agent coordinator failed",
        errorCode: "multi-agent-coordinator",
        errorMessage: message,
      }).catch(() => undefined);
      const results = plan.steps.map(step => states.get(step.id)?.result ?? skippedResult(step, message));
      return finishPlan(plan, signal.aborted ? "cancelled" : "failed", results, startedAt, message);
    }
  }

  private async runStep(
    plan: AgentExecutionPlan,
    parentTask: TaskRecord | null,
    state: StepExecutionState,
    states: Map<string, StepExecutionState>,
    signal: AbortSignal,
  ): Promise<void> {
    const step = state.step;
    const startedAt = Date.now();
    const runs: AgentRunResult[] = [];
    const excludedAgents: string[] = [];
    let attempt = 0;
    let lastAgentId: string | null = null;
    let lastError = `No connector can perform ${step.title}.`;

    while (!signal.aborted) {
      attempt += 1;
      const route = this.router.route(step, excludedAgents);
      const agentId = route.selectedAgentId;
      if (!agentId) {
        state.result = failedResult(step, lastAgentId, attempt - 1, lastError, "no-capable-agent", startedAt, runs);
        return;
      }
      lastAgentId = agentId;

      let runResult: AgentRunResult | null = null;
      let startError: string | null = null;
      try {
        if (this.bridge) {
          const execution = await this.bridge.executeAsTask(agentId, {
            input: step.input,
            requestedCapabilities: step.requiredCapabilities,
            context: {
              planId: plan.id,
              stepId: step.id,
              dependencyResults: dependencyOutputs(step, states),
            },
            metadata: step.metadata,
            parentTaskId: parentTask?.id ?? null,
          }, {
            title: step.title,
            description: step.description,
            source: `Agent plan: ${plan.title}`,
            agentLabel: this.runtime.registry.get(agentId)?.manifest.label ?? agentId,
            parentId: parentTask?.id ?? null,
            metadata: {
              kind: "agent-plan-step",
              planId: plan.id,
              planStepId: step.id,
              celebrateOnComplete: false,
              conversationTask: false,
              ...step.metadata,
            },
          }, { timeoutMs: step.timeoutMs, signal });
          runResult = await execution.run.result;
        } else {
          const handle = this.runtime.start(agentId, {
            input: step.input,
            requestedCapabilities: step.requiredCapabilities,
            context: { planId: plan.id, stepId: step.id },
            metadata: step.metadata,
            parentTaskId: parentTask?.id ?? null,
          }, { timeoutMs: step.timeoutMs, signal });
          for await (const _event of handle.events) { /* Task bridge is optional. */ }
          runResult = await handle.result;
        }
      } catch (caught) {
        startError = caught instanceof Error ? caught.message : String(caught);
        lastError = startError;
      }

      if (runResult) {
        runs.push(runResult);
        lastError = runResult.summary;
        if (runResult.status === "completed") {
          state.result = {
            stepId: step.id,
            status: "completed",
            agentId,
            attempts: attempt,
            summary: runResult.summary,
            output: runResult.output,
            artifacts: runResult.artifacts,
            startedAt,
            finishedAt: Date.now(),
            runs,
          };
          return;
        }
        if (runResult.status === "cancelled" || signal.aborted) {
          state.result = {
            stepId: step.id,
            status: "cancelled",
            agentId,
            attempts: attempt,
            summary: runResult.summary,
            artifacts: runResult.artifacts,
            startedAt,
            finishedAt: Date.now(),
            runs,
          };
          return;
        }
      }

      const alternative = this.router.route(step, [...excludedAgents, agentId]).selectedAgentId !== null;
      const action = this.recovery.decide({
        step,
        attempt,
        result: runResult,
        hasAlternativeAgent: alternative,
        startError,
      });
      if (action.type === "continue-optional-step") {
        state.result = skippedResult(step, lastError, startedAt, attempt, agentId, runs);
        return;
      }
      if (action.type === "fail-plan") {
        state.result = failedResult(step, agentId, attempt, action.reason, runResult?.errorCode, startedAt, runs);
        return;
      }
      if (action.type === "try-next-agent") excludedAgents.push(agentId);
      await delay(action.delayMs, signal);
    }

    state.result = {
      stepId: step.id,
      status: "cancelled",
      agentId: lastAgentId,
      attempts: attempt,
      summary: String(signal.reason ?? "Plan cancelled."),
      artifacts: [],
      startedAt,
      finishedAt: Date.now(),
      runs,
    };
  }

  private async createParentTask(plan: AgentExecutionPlan): Promise<TaskRecord | null> {
    if (!this.tasks) return null;
    return this.tasks.create({
      title: plan.title,
      description: plan.description ?? "Multi-agent execution plan",
      source: "Phase Gamma coordinator",
      agentId: null,
      agentLabel: "Multi-agent coordinator",
      metadata: {
        kind: "multi-agent-plan",
        planId: plan.id,
        celebrateOnComplete: plan.celebrateOnComplete === true,
        conversationTask: false,
        ...plan.metadata,
      },
    });
  }

  private async transitionParent(
    parent: TaskRecord | null,
    status: "running" | "completed" | "failed" | "cancelled",
    patch: Parameters<AgentTaskServicePort["transition"]>[2],
  ): Promise<void> {
    if (!parent || !this.tasks) return;
    await this.tasks.transition(parent.id, status, patch);
  }

  private cancelPending(states: Map<string, StepExecutionState>, reason: string): AgentPlanStepResult[] {
    const now = Date.now();
    for (const state of states.values()) {
      if (state.result) continue;
      state.result = {
        stepId: state.step.id,
        status: "cancelled",
        agentId: null,
        attempts: 0,
        summary: reason,
        artifacts: [],
        startedAt: null,
        finishedAt: now,
        runs: [],
      };
    }
    return [...states.values()].map(state => state.result as AgentPlanStepResult);
  }
}

function dependenciesCompleted(step: AgentPlanStep, states: Map<string, StepExecutionState>): boolean {
  return (step.dependsOn ?? []).every(id => states.get(id)?.result?.status === "completed");
}

function hasFailedDependency(step: AgentPlanStep, states: Map<string, StepExecutionState>): boolean {
  return (step.dependsOn ?? []).some(id => {
    const status = states.get(id)?.result?.status;
    return status === "failed" || status === "cancelled" || status === "skipped";
  });
}

function dependencyOutputs(
  step: AgentPlanStep,
  states: Map<string, StepExecutionState>,
): readonly Readonly<Record<string, unknown>>[] {
  return (step.dependsOn ?? []).flatMap(dependencyId => {
    const result = states.get(dependencyId)?.result;
    if (!result || result.status !== "completed") return [];
    return [{
      stepId: dependencyId,
      agentId: result.agentId,
      summary: result.summary,
      output: result.output,
      artifacts: result.artifacts,
    }];
  });
}

function skippedResult(
  step: AgentPlanStep,
  summary: string,
  startedAt: number | null = null,
  attempts = 0,
  agentId: string | null = null,
  runs: readonly AgentRunResult[] = [],
): AgentPlanStepResult {
  return {
    stepId: step.id,
    status: "skipped",
    agentId,
    attempts,
    summary,
    artifacts: [],
    startedAt,
    finishedAt: Date.now(),
    runs,
  };
}

function failedResult(
  step: AgentPlanStep,
  agentId: string | null,
  attempts: number,
  summary: string,
  errorCode: string | undefined,
  startedAt: number,
  runs: readonly AgentRunResult[],
): AgentPlanStepResult {
  return {
    stepId: step.id,
    status: "failed",
    agentId,
    attempts,
    summary,
    artifacts: runs.flatMap(run => run.artifacts),
    errorCode,
    startedAt,
    finishedAt: Date.now(),
    runs,
  };
}

function finishPlan(
  plan: AgentExecutionPlan,
  status: AgentPlanResult["status"],
  steps: readonly AgentPlanStepResult[],
  startedAt: number,
  summary: string,
): AgentPlanResult {
  return { planId: plan.id, status, summary, steps, startedAt, finishedAt: Date.now() };
}

function progressFor(results: readonly AgentPlanStepResult[]): number {
  if (results.length === 0) return 0;
  return Math.round((results.filter(result => result.status === "completed").length / results.length) * 100);
}

function summarizeResults(plan: AgentExecutionPlan, results: readonly AgentPlanStepResult[]): string {
  const completed = results.filter(result => result.status === "completed").length;
  const skipped = results.filter(result => result.status === "skipped").length;
  return `${plan.title} completed ${completed}/${results.length} steps${skipped ? ` with ${skipped} optional/skipped` : ""}.`;
}

function delay(milliseconds: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || milliseconds <= 0) return Promise.resolve();
  return new Promise(resolve => {
    const timer = globalThis.setTimeout(resolve, milliseconds);
    signal.addEventListener("abort", () => {
      globalThis.clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}
