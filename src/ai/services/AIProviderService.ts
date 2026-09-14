import { invoke } from "@tauri-apps/api/core";
import type {
  AddAICredentialInput,
  AICredentialSummary,
  AIExecuteRequest,
  AIExecuteResult,
  AIProviderConfig,
  AIProviderListener,
  AIProviderSnapshot,
  AIProviderTestResult,
  AIRoutingSettings,
  UpdateAICredentialInput,
} from "../models/AIProviderTypes";

const EMPTY_SNAPSHOT: AIProviderSnapshot = {
  providers: [],
  credentials: [],
  routing: {
    crossProviderFailover: true,
    warnOnLastKey: true,
    lowQuotaWarningPercent: 10,
    requestTimeoutSeconds: 90,
    maximumAttempts: 12,
  },
  activeProviderId: null,
  activeCredentialId: null,
  metadataPath: "Available in the Tauri desktop build",
  secretStore: "Operating-system credential vault",
};

export class AIProviderService {
  private snapshot: AIProviderSnapshot = EMPTY_SNAPSHOT;
  private readonly listeners = new Set<AIProviderListener>();

  get nativeAvailable(): boolean {
    return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  }

  getSnapshot(): AIProviderSnapshot {
    return this.snapshot;
  }

  subscribe(listener: AIProviderListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  hasConfiguredRoute(requiredCapabilities: readonly string[] = ["text"]): boolean {
    return this.snapshot.providers.some(provider =>
      provider.enabled
      && requiredCapabilities.every(required => provider.capabilities.includes(required))
      && (
        !provider.requiresCredential ||
        this.snapshot.credentials.some(credential => credential.providerId === provider.id && credential.enabled)
      ),
    );
  }

  async initialize(): Promise<AIProviderSnapshot> {
    if (!this.nativeAvailable) return this.snapshot;
    return this.replace(await invoke<AIProviderSnapshot>("ai_provider_initialize"));
  }

  async refresh(): Promise<AIProviderSnapshot> {
    if (!this.nativeAvailable) return this.snapshot;
    return this.replace(await invoke<AIProviderSnapshot>("ai_provider_snapshot"));
  }

  async saveProvider(provider: AIProviderConfig): Promise<AIProviderSnapshot> {
    this.assertNative();
    return this.replace(await invoke<AIProviderSnapshot>("ai_provider_save_provider", { provider }));
  }

  async removeProvider(providerId: string): Promise<AIProviderSnapshot> {
    this.assertNative();
    return this.replace(await invoke<AIProviderSnapshot>("ai_provider_remove_provider", { providerId }));
  }

  async addCredential(input: AddAICredentialInput): Promise<AIProviderSnapshot> {
    this.assertNative();
    const result = await invoke<AIProviderSnapshot>("ai_provider_add_credential", { input });
    return this.replace(result);
  }

  async updateCredential(input: UpdateAICredentialInput): Promise<AIProviderSnapshot> {
    this.assertNative();
    return this.replace(await invoke<AIProviderSnapshot>("ai_provider_update_credential", { input }));
  }

  async deleteCredential(credentialId: string): Promise<AIProviderSnapshot> {
    this.assertNative();
    return this.replace(await invoke<AIProviderSnapshot>("ai_provider_delete_credential", { credentialId }));
  }

  async resetCredential(credentialId: string): Promise<AIProviderSnapshot> {
    this.assertNative();
    return this.replace(await invoke<AIProviderSnapshot>("ai_provider_reset_credential", { credentialId }));
  }

  async updateRouting(routing: AIRoutingSettings): Promise<AIProviderSnapshot> {
    this.assertNative();
    return this.replace(await invoke<AIProviderSnapshot>("ai_provider_update_routing", { routing }));
  }

  async testProvider(providerId: string, credentialId?: string): Promise<AIProviderTestResult> {
    this.assertNative();
    const result = await invoke<AIProviderTestResult>("ai_provider_test", {
      providerId,
      credentialId: credentialId ?? null,
    });
    await this.refresh();
    return result;
  }

  async execute(request: AIExecuteRequest): Promise<AIExecuteResult> {
    this.assertNative();
    try {
      return await invoke<AIExecuteResult>("ai_provider_execute", { request });
    } finally {
      await this.refresh();
    }
  }

  credentialsFor(providerId: string): readonly AICredentialSummary[] {
    return this.snapshot.credentials
      .filter(credential => credential.providerId === providerId)
      .sort((left, right) => left.priority - right.priority || left.createdAt - right.createdAt);
  }

  private replace(snapshot: AIProviderSnapshot): AIProviderSnapshot {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener(snapshot);
    return snapshot;
  }

  private assertNative(): void {
    if (!this.nativeAvailable) {
      throw new Error("AI provider management is available only in the Tauri desktop build.");
    }
  }
}
