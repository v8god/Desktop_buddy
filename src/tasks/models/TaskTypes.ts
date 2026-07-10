export type TaskStatus =
  | "created"
  | "queued"
  | "running"
  | "waiting-for-user"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted";

export type TaskPriority = "low" | "normal" | "high" | "urgent";

export type TaskFailureCategory =
  | "configuration"
  | "authentication"
  | "network"
  | "rate-limit"
  | "provider-unavailable"
  | "tool-execution"
  | "invalid-input"
  | "permission"
  | "dependency"
  | "cancelled"
  | "internal";

export interface TaskResultFile {
  readonly name: string;
  readonly path?: string;
  readonly kind?: string;
}

export interface TaskMetadata extends Record<string, unknown> {
  readonly kind?: string;
  readonly conversationTask?: boolean;
  readonly celebrateOnComplete?: boolean;
  readonly requiresApproval?: boolean;
  readonly simulationKind?: "success" | "failure" | "approval";
  readonly simulationVersion?: number;
  readonly executorKind?: string;
  readonly retryable?: boolean;
  readonly replayVersion?: number;
  readonly replayPayloadJson?: string;
  readonly failureCategory?: TaskFailureCategory | null;
  readonly resultFiles?: readonly TaskResultFile[];
  readonly dependencies?: readonly string[];
  readonly memoryRecorded?: boolean;
}


export interface TaskExecutorContext {
  readonly signal: AbortSignal;
  report(progress: number, currentStep: string): Promise<void>;
  append(message: string, progress?: number | null): Promise<void>;
}

export interface TaskExecutorResult {
  readonly summary: string;
  readonly currentStep?: string;
  readonly resultFiles?: readonly TaskResultFile[];
}

export type TaskExecutor = (task: TaskRecord, context: TaskExecutorContext) => Promise<TaskExecutorResult>;

export interface TaskRecord {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly source: string;
  readonly agentId: string | null;
  readonly agentLabel: string | null;
  readonly status: TaskStatus;
  readonly progress: number;
  readonly currentStep: string | null;
  readonly priority: TaskPriority;
  readonly parentId: string | null;
  readonly createdAt: number;
  readonly startedAt: number | null;
  readonly completedAt: number | null;
  readonly updatedAt: number;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly resultSummary: string | null;
  readonly metadataJson: string;
}

export interface TaskEventRecord {
  readonly id: string;
  readonly taskId: string;
  readonly eventType: string;
  readonly message: string;
  readonly progress: number | null;
  readonly createdAt: number;
  readonly metadataJson: string;
}

export interface TaskStats {
  readonly total: number;
  readonly active: number;
  readonly waiting: number;
  readonly completed: number;
  readonly failed: number;
  readonly cancelled: number;
}

export interface TaskSnapshot {
  readonly initialized: boolean;
  readonly loading: boolean;
  readonly tasks: readonly TaskRecord[];
  readonly events: readonly TaskEventRecord[];
  readonly stats: TaskStats;
  readonly databasePath: string;
  readonly error: string | null;
  readonly lastEvent: TaskEventRecord | null;
}

export interface CreateTaskInput {
  readonly title: string;
  readonly description?: string;
  readonly source?: string;
  readonly agentId?: string | null;
  readonly agentLabel?: string | null;
  readonly priority?: TaskPriority;
  readonly parentId?: string | null;
  readonly metadata?: Record<string, unknown>;
}

export type TaskListener = (snapshot: TaskSnapshot) => void;
