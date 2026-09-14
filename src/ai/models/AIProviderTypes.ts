export type AIProviderProtocol =
  | "openai-compatible"
  | "google-gemini"
  | "anthropic"
  | "simple-json";

export type AIProviderAuthMode =
  | "bearer"
  | "x-goog-api-key"
  | "x-api-key"
  | "custom-header"
  | "none";

export type AICredentialStatus =
  | "untested"
  | "healthy"
  | "rate-limited"
  | "cooling-down"
  | "exhausted"
  | "invalid"
  | "revoked"
  | "configuration-error"
  | "disabled";

export interface AIProviderConfig {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
  readonly enabled: boolean;
  readonly priority: number;
  readonly baseUrl: string;
  readonly chatPath: string;
  readonly healthPath: string;
  readonly defaultModel: string;
  readonly allowedModels: readonly string[];
  readonly capabilities: readonly string[];
  readonly protocol: AIProviderProtocol;
  readonly requiresCredential: boolean;
  readonly authMode: AIProviderAuthMode;
  readonly authHeader: string;
  readonly authPrefix: string;
  readonly builtin: boolean;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface AICredentialSummary {
  readonly id: string;
  readonly providerId: string;
  readonly label: string;
  readonly priority: number;
  readonly enabled: boolean;
  readonly status: AICredentialStatus;
  readonly maskedKey: string;
  readonly lastFour: string;
  readonly cooldownUntil: number | null;
  readonly exhaustedUntil: number | null;
  readonly lastSuccessAt: number | null;
  readonly lastFailureAt: number | null;
  readonly lastError: string | null;
  readonly consecutiveFailures: number;
  readonly usageLimit: number | null;
  readonly usageRemaining: number | null;
  readonly usageReset: string | null;
  readonly usageCheckedAt: number | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface AIRoutingSettings {
  readonly crossProviderFailover: boolean;
  readonly warnOnLastKey: boolean;
  readonly lowQuotaWarningPercent: number;
  readonly requestTimeoutSeconds: number;
  readonly maximumAttempts: number;
}

export interface AIProviderSnapshot {
  readonly providers: readonly AIProviderConfig[];
  readonly credentials: readonly AICredentialSummary[];
  readonly routing: AIRoutingSettings;
  readonly activeProviderId: string | null;
  readonly activeCredentialId: string | null;
  readonly metadataPath: string;
  readonly secretStore: string;
}

export interface AddAICredentialInput {
  readonly providerId: string;
  readonly label: string;
  readonly secret: string;
  readonly priority?: number;
}

export interface UpdateAICredentialInput {
  readonly id: string;
  readonly label?: string;
  readonly priority?: number;
  readonly enabled?: boolean;
  readonly replacementSecret?: string;
}

export interface AIMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface AIImageAttachment {
  readonly mediaType: "image/png" | "image/jpeg";
  readonly dataBase64: string;
  readonly detail?: "auto" | "low" | "high";
}

export interface AIExecuteRequest {
  readonly messages: readonly AIMessage[];
  readonly images?: readonly AIImageAttachment[];
  readonly preferredProviderId?: string;
  readonly preferredModel?: string;
  readonly requiredCapabilities?: readonly string[];
  readonly temperature?: number;
  readonly maxOutputTokens?: number;
  readonly allowCrossProviderFailover?: boolean;
}

export interface AIUsage {
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly totalTokens: number | null;
}

export interface AIExecuteResult {
  readonly text: string;
  readonly providerId: string;
  readonly providerLabel: string;
  readonly model: string;
  readonly credentialId: string | null;
  readonly credentialLabel: string;
  readonly warnings: readonly string[];
  readonly usage: AIUsage | null;
  readonly attempts: number;
}

export interface AIProviderTestResult {
  readonly providerId: string;
  readonly credentialId: string | null;
  readonly ok: boolean;
  readonly status: string;
  readonly detail: string;
  readonly usageLimit: number | null;
  readonly usageRemaining: number | null;
  readonly usageReset: string | null;
}

export type AIProviderListener = (snapshot: AIProviderSnapshot) => void;
