import type { AgentRunResult } from "../models/AgentTypes";
import type { AgentPlanStep, AgentRecoveryAction } from "./AgentPlanningTypes";

export class AgentRecoveryPolicy {
  decide(input: {
    readonly step: AgentPlanStep;
    readonly attempt: number;
    readonly result: AgentRunResult | null;
    readonly hasAlternativeAgent: boolean;
    readonly startError?: string | null;
  }): AgentRecoveryAction {
    const maximumAttempts = Math.max(1, input.step.maximumAttempts ?? 2);
    const canRetry = input.attempt < maximumAttempts;
    const retryable = input.result?.retryable === true || isRetryableStartError(input.startError);

    if (canRetry && retryable) {
      if (input.hasAlternativeAgent) return { type: "try-next-agent", delayMs: retryDelay(input.attempt) };
      return { type: "retry-same-agent", delayMs: retryDelay(input.attempt) };
    }
    if (input.step.optional) return { type: "continue-optional-step" };
    return {
      type: "fail-plan",
      reason: input.result?.summary ?? input.startError ?? `Step ${input.step.id} failed.`,
    };
  }
}

function retryDelay(attempt: number): number {
  return Math.min(4_000, 350 * Math.pow(2, Math.max(0, attempt - 1)));
}

function isRetryableStartError(message: string | null | undefined): boolean {
  if (!message) return false;
  return /busy|timeout|temporar|network|rate.?limit|unavailable|connection/iu.test(message);
}
