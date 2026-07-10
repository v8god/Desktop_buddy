import type {
  AgentConfigurationSnapshot,
  AgentExecutionConfiguration,
  AgentManifest,
  AgentSecretAccessor,
} from "../models/AgentTypes";

export interface AgentSecretStore {
  has(reference: string): Promise<boolean> | boolean;
  read(reference: string): Promise<string>;
}

export interface MutableAgentSecretStore extends AgentSecretStore {
  set(reference: string, secret: string): Promise<void> | void;
  delete(reference: string): Promise<void> | void;
}

interface StoredAgentConfiguration {
  publicValues: Record<string, unknown>;
  secretReferences: Record<string, string>;
  updatedAt: number;
}

/**
 * Keeps agent configuration separate from credentials. Connectors see only a
 * scoped accessor for the fields declared by their manifest; they never receive
 * the global provider/key store or the ability to enumerate unrelated secrets.
 */
export class AgentConfigurationBoundary {
  private readonly configurations = new Map<string, StoredAgentConfiguration>();

  constructor(private readonly secrets: AgentSecretStore) {}

  setConfiguration(
    agentId: string,
    publicValues: Readonly<Record<string, unknown>>,
    secretReferences: Readonly<Record<string, string>> = {},
  ): void {
    this.configurations.set(agentId, {
      publicValues: { ...publicValues },
      secretReferences: { ...secretReferences },
      updatedAt: Date.now(),
    });
  }

  clearConfiguration(agentId: string): void {
    this.configurations.delete(agentId);
  }

  async snapshot(manifest: AgentManifest): Promise<AgentConfigurationSnapshot> {
    const stored = this.configurations.get(manifest.id) ?? {
      publicValues: {},
      secretReferences: {},
      updatedAt: 0,
    };
    const validationErrors = await validateConfiguration(manifest, stored, this.secrets);
    return {
      agentId: manifest.id,
      publicValues: redactPublicValues(manifest, stored.publicValues),
      secretReferences: { ...stored.secretReferences },
      configured: validationErrors.length === 0,
      validationErrors,
      updatedAt: stored.updatedAt,
    };
  }

  async createExecutionConfiguration(manifest: AgentManifest): Promise<AgentExecutionConfiguration> {
    const stored = this.configurations.get(manifest.id) ?? {
      publicValues: {},
      secretReferences: {},
      updatedAt: 0,
    };
    const errors = await validateConfiguration(manifest, stored, this.secrets);
    if (errors.length > 0) {
      throw new Error(`Agent ${manifest.id} is not configured: ${errors.join(" ")}`);
    }

    const allowedSecretFields = new Set(
      (manifest.configuration ?? [])
        .filter(field => field.type === "secret-reference")
        .map(field => field.key),
    );
    const resolvedPublicValues = Object.fromEntries(
      (manifest.configuration ?? [])
        .filter(field => field.type !== "secret-reference")
        .map(field => [field.key, stored.publicValues[field.key] ?? field.defaultValue])
        .filter(([, value]) => value !== undefined),
    );
    for (const [key, value] of Object.entries(stored.publicValues)) {
      if (!(key in resolvedPublicValues)) resolvedPublicValues[key] = value;
    }

    const accessor: AgentSecretAccessor = {
      has: fieldKey => allowedSecretFields.has(fieldKey) && Boolean(stored.secretReferences[fieldKey]),
      read: async fieldKey => {
        if (!allowedSecretFields.has(fieldKey)) {
          throw new Error(`Agent ${manifest.id} requested undeclared secret field ${fieldKey}.`);
        }
        const reference = stored.secretReferences[fieldKey];
        if (!reference) throw new Error(`No secret reference is configured for ${fieldKey}.`);
        return this.secrets.read(reference);
      },
    };

    return {
      publicValues: Object.freeze(resolvedPublicValues),
      secretReferences: Object.freeze({ ...stored.secretReferences }),
      secrets: accessor,
    };
  }
}

/** Development/self-test only. Production secrets should remain in the existing
 * Tauri credential backend and be exposed through an AgentSecretStore adapter. */
export class InMemoryAgentSecretStore implements MutableAgentSecretStore {
  private readonly values = new Map<string, string>();

  has(reference: string): boolean {
    return this.values.has(reference);
  }

  async read(reference: string): Promise<string> {
    const secret = this.values.get(reference);
    if (secret === undefined) throw new Error(`Secret reference ${reference} was not found.`);
    return secret;
  }

  set(reference: string, secret: string): void {
    this.values.set(reference, secret);
  }

  delete(reference: string): void {
    this.values.delete(reference);
  }
}

async function validateConfiguration(
  manifest: AgentManifest,
  stored: StoredAgentConfiguration,
  secrets: AgentSecretStore,
): Promise<string[]> {
  const errors: string[] = [];
  for (const field of manifest.configuration ?? []) {
    if (!field.required) continue;
    if (field.type === "secret-reference") {
      const reference = stored.secretReferences[field.key];
      if (!reference || !(await secrets.has(reference))) {
        errors.push(`${field.label} is required.`);
      }
      continue;
    }
    const value = stored.publicValues[field.key] ?? field.defaultValue;
    if (value === undefined || value === null || value === "") {
      errors.push(`${field.label} is required.`);
    }
  }
  return errors;
}

function redactPublicValues(
  manifest: AgentManifest,
  values: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const secretFields = new Set(
    (manifest.configuration ?? [])
      .filter(field => field.type === "secret-reference")
      .map(field => field.key),
  );
  return Object.fromEntries(
    Object.entries(values).filter(([key]) => !secretFields.has(key)),
  );
}
