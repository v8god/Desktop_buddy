import type { AgentArtifact, AgentRunResult } from "../models/AgentTypes";

export interface AgentPlanStep {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly input: unknown;
  readonly requiredCapabilities: readonly string[];
  readonly dependsOn?: readonly string[];
  readonly preferredAgentId?: string | null;
  readonly optional?: boolean;
  readonly maximumAttempts?: number;
  readonly timeoutMs?: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface AgentExecutionPlan {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly steps: readonly AgentPlanStep[];
  readonly maximumParallelism?: number;
  readonly celebrateOnComplete?: boolean;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export type AgentPlanStepStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "skipped"
  | "cancelled";

export interface AgentPlanStepResult {
  readonly stepId: string;
  readonly status: AgentPlanStepStatus;
  readonly agentId: string | null;
  readonly attempts: number;
  readonly summary: string;
  readonly output?: unknown;
  readonly artifacts: readonly AgentArtifact[];
  readonly errorCode?: string;
  readonly startedAt: number | null;
  readonly finishedAt: number;
  readonly runs: readonly AgentRunResult[];
}

export interface AgentPlanResult {
  readonly planId: string;
  readonly status: "completed" | "failed" | "cancelled";
  readonly summary: string;
  readonly steps: readonly AgentPlanStepResult[];
  readonly startedAt: number;
  readonly finishedAt: number;
}

export interface AgentRouteCandidate {
  readonly agentId: string;
  readonly score: number;
  readonly reasons: readonly string[];
}

export interface AgentRouteDecision {
  readonly requiredCapabilities: readonly string[];
  readonly candidates: readonly AgentRouteCandidate[];
  readonly selectedAgentId: string | null;
  readonly rejectionReasons: readonly string[];
}

export type AgentRecoveryAction =
  | { readonly type: "retry-same-agent"; readonly delayMs: number }
  | { readonly type: "try-next-agent"; readonly delayMs: number }
  | { readonly type: "continue-optional-step" }
  | { readonly type: "fail-plan"; readonly reason: string };

export interface AgentPlanExecutionHandle {
  readonly planId: string;
  readonly result: Promise<AgentPlanResult>;
  cancel(reason?: string): void;
}
