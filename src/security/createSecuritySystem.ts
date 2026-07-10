import { AgentSecurityGateService } from "./services/AgentSecurityGateService";
import { EmergencyStopService } from "./services/EmergencyStopService";
import { NativeSecurityBridge } from "./services/NativeSecurityBridge";
import { PermissionPolicyService } from "./services/PermissionPolicyService";
import { SandboxPolicyService } from "./services/SandboxPolicyService";
import { SecurityAuditService } from "./services/SecurityAuditService";
import { UntrustedContentGuard } from "./services/UntrustedContentGuard";

export interface AgentSecuritySystem {
  readonly policies: PermissionPolicyService;
  readonly audit: SecurityAuditService;
  readonly emergencyStop: EmergencyStopService;
  readonly gate: AgentSecurityGateService;
  readonly untrustedContent: UntrustedContentGuard;
  readonly sandbox: SandboxPolicyService;
  readonly native: NativeSecurityBridge;
  initialize(): Promise<void>;
}

export function createSecuritySystem(): AgentSecuritySystem {
  const policies = new PermissionPolicyService();
  const audit = new SecurityAuditService();
  const emergencyStop = new EmergencyStopService();
  const gate = new AgentSecurityGateService(policies, audit, emergencyStop);
  const untrustedContent = new UntrustedContentGuard(audit);
  const sandbox = new SandboxPolicyService(audit);
  const native = new NativeSecurityBridge();
  return {
    policies,
    audit,
    emergencyStop,
    gate,
    untrustedContent,
    sandbox,
    native,
    initialize: async () => {
      await Promise.all([audit.initialize(), emergencyStop.initialize()]);
    },
  };
}
