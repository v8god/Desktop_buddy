import { TypedEventBus } from "../../app/events/TypedEventBus";
import type {
  AgentConnector,
  AgentHealthReport,
  AgentManifest,
  AgentRegistryEntry,
  AgentRegistrySnapshot,
  AgentRuntimeEvents,
} from "../models/AgentTypes";

export class AgentRegistry {
  private readonly connectors = new Map<string, AgentConnector>();
  private readonly registeredAt = new Map<string, number>();
  private readonly health = new Map<string, AgentHealthReport>();

  constructor(private readonly events?: TypedEventBus<AgentRuntimeEvents>) {}

  register(connector: AgentConnector, options: { readonly replace?: boolean } = {}): void {
    validateManifest(connector.manifest);
    const existing = this.connectors.get(connector.manifest.id);
    if (existing && !options.replace) {
      throw new Error(`Agent ${connector.manifest.id} is already registered.`);
    }
    if (existing && existing !== connector) void existing.dispose?.();
    this.connectors.set(connector.manifest.id, connector);
    this.registeredAt.set(connector.manifest.id, Date.now());
    this.health.delete(connector.manifest.id);
    this.events?.emit("agent:registered", { agentId: connector.manifest.id, at: Date.now() });
  }

  async unregister(agentId: string): Promise<void> {
    const connector = this.connectors.get(agentId);
    if (!connector) return;
    this.connectors.delete(agentId);
    this.registeredAt.delete(agentId);
    this.health.delete(agentId);
    await connector.dispose?.();
    this.events?.emit("agent:unregistered", { agentId, at: Date.now() });
  }

  get(agentId: string): AgentConnector | null {
    return this.connectors.get(agentId) ?? null;
  }

  list(): readonly AgentConnector[] {
    return [...this.connectors.values()].sort((left, right) =>
      left.manifest.label.localeCompare(right.manifest.label),
    );
  }

  findByCapabilities(requiredCapabilities: readonly string[]): readonly AgentConnector[] {
    const requested = new Set(requiredCapabilities);
    return this.list().filter(connector => {
      const available = new Set(connector.manifest.capabilities.map(capability => capability.id));
      return [...requested].every(capability => available.has(capability));
    });
  }

  setHealth(report: AgentHealthReport): void {
    if (!this.connectors.has(report.agentId)) return;
    this.health.set(report.agentId, report);
    this.events?.emit("agent:health", report);
  }

  getHealth(agentId: string): AgentHealthReport | null {
    return this.health.get(agentId) ?? null;
  }

  snapshot(): AgentRegistrySnapshot {
    const agents: AgentRegistryEntry[] = this.list().map(connector => ({
      manifest: connector.manifest,
      registeredAt: this.registeredAt.get(connector.manifest.id) ?? 0,
      health: this.health.get(connector.manifest.id) ?? null,
    }));
    return { agents };
  }
}

function validateManifest(manifest: AgentManifest): void {
  if (!/^[a-z0-9][a-z0-9._-]{2,79}$/u.test(manifest.id)) {
    throw new Error(`Invalid agent id: ${manifest.id}`);
  }
  if (!manifest.label.trim()) throw new Error(`Agent ${manifest.id} has no label.`);
  if (!/^\d+\.\d+\.\d+(?:[-+][a-z0-9.-]+)?$/iu.test(manifest.version)) {
    throw new Error(`Agent ${manifest.id} has an invalid semantic version.`);
  }
  const capabilities = manifest.capabilities.map(capability => capability.id);
  if (capabilities.length === 0) throw new Error(`Agent ${manifest.id} declares no capabilities.`);
  if (new Set(capabilities).size !== capabilities.length) {
    throw new Error(`Agent ${manifest.id} declares duplicate capabilities.`);
  }
  if ((manifest.maximumConcurrency ?? 1) < 1) {
    throw new Error(`Agent ${manifest.id} must allow at least one concurrent run.`);
  }
}
