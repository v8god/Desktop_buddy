import {
  AgentConfigurationBoundary,
  type AgentSecretStore,
} from "./config/AgentConfigurationBoundary";
import type { AgentConnector } from "./models/AgentTypes";
import { AgentConnectorRuntime } from "./runtime/AgentConnectorRuntime";
import {
  AgentTaskBridge,
  type AgentTaskServicePort,
} from "./runtime/AgentTaskBridge";
import { MultiAgentCoordinator } from "./planning/MultiAgentCoordinator";
import { createSecuritySystem, type AgentSecuritySystem } from "../security/createSecuritySystem";

export interface AgentSystem {
  readonly configuration: AgentConfigurationBoundary;
  readonly runtime: AgentConnectorRuntime;
  readonly tasks: AgentTaskBridge | null;
  readonly coordinator: MultiAgentCoordinator;
  readonly security: AgentSecuritySystem;
  register(connector: AgentConnector, options?: { readonly replace?: boolean }): void;
  unregister(agentId: string): Promise<void>;
}

export function createAgentSystem(
  secretStore: AgentSecretStore,
  taskService?: AgentTaskServicePort,
): AgentSystem {
  const configuration = new AgentConfigurationBoundary(secretStore);
  const security = createSecuritySystem();
  const runtime = new AgentConnectorRuntime(configuration, security.gate, security.untrustedContent);
  security.emergencyStop.subscribe(state => {
    if (!state.engaged) return;
    runtime.cancelAll(state.reason ?? "Emergency stop engaged.");
    security.audit.record({
      category: "emergency-stop",
      action: "cancel-all-agent-runs",
      outcome: "cancelled",
      detail: state.reason ?? "Emergency stop engaged.",
    });
  });
  const taskBridge = taskService ? new AgentTaskBridge(runtime, taskService) : null;
  const coordinator = new MultiAgentCoordinator(runtime, taskBridge, taskService ?? null);
  return {
    configuration,
    runtime,
    tasks: taskBridge,
    coordinator,
    security,
    register: (connector, options) => runtime.registry.register(connector, options),
    unregister: agentId => runtime.registry.unregister(agentId),
  };
}
