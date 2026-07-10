import type { AgentRuntimeSnapshot } from "../../agents/models/AgentTypes";
import type {
  CapabilityPermissionPolicy,
  EmergencyStopState,
  PendingPermissionRequest,
  PermissionDecision,
  ScopedPermissionGrant,
  SecurityAuditEvent,
} from "../../security/models/SecurityTypes";
import { scopeLabel } from "../../security/services/PermissionPolicyService";

interface SecurityPanelProps {
  readonly policies: readonly CapabilityPermissionPolicy[];
  readonly pending: readonly PendingPermissionRequest[];
  readonly grants: readonly ScopedPermissionGrant[];
  readonly auditEvents: readonly SecurityAuditEvent[];
  readonly emergency: EmergencyStopState;
  readonly runtime: AgentRuntimeSnapshot;
  readonly testResult: string | null;
  readonly onPolicyDecisionChange: (capability: string, decision: PermissionDecision) => void;
  readonly onResetPolicies: () => void;
  readonly onRunPermissionTest: () => void;
  readonly onRunSafeAgentTest: () => void;
  readonly onRunInjectionTest: () => void;
  readonly onRunSandboxTest: () => void;
  readonly onRunNativeProcessTest: () => void;
  readonly onPickFolderScope: () => void;
  readonly onNormalizeDomainScope: () => void;
  readonly onApprovePendingOnce: (requestId: string) => void;
  readonly onApprovePendingTask: (requestId: string) => void;
  readonly onApprovePendingSession: (requestId: string) => void;
  readonly onDenyPending: (requestId: string) => void;
  readonly onRevokeGrant: (grantId: string) => void;
  readonly onRevokeSessionGrants: () => void;
  readonly onEngageEmergencyStop: (reason: string) => void;
  readonly onResetEmergencyStop: () => void;
  readonly onClearAudit: () => void;
}

export function SecurityPanel(props: SecurityPanelProps) {
  const {
    policies,
    pending,
    grants,
    auditEvents,
    emergency,
    runtime,
    testResult,
  } = props;

  return (
    <div className="quick-panel-content security-panel">
      <section className={`security-emergency-card ${emergency.engaged ? "engaged" : "clear"}`}>
        <div>
          <strong>{emergency.engaged ? "Emergency stop active" : "Agent execution enabled"}</strong>
          <small>
            {emergency.engaged
              ? emergency.reason ?? "New agent runs are blocked and active runs were cancelled."
              : `${runtime.activeRuns.length} active agent run${runtime.activeRuns.length === 1 ? "" : "s"}. Ctrl+Shift+F12 triggers the system-wide emergency stop, even when another app is focused.`}
          </small>
        </div>
        {emergency.engaged ? (
          <button type="button" onClick={props.onResetEmergencyStop}>Reset emergency stop</button>
        ) : (
          <button
            type="button"
            className="danger"
            onClick={() => {
              if (!window.confirm("Stop every active agent run and block new runs until manually reset?")) return;
              props.onEngageEmergencyStop("Emergency stop engaged from the Security panel.");
            }}
          >Emergency stop</button>
        )}
      </section>

      <section className="security-summary-grid">
        <div><b>{runtime.activeRuns.length}</b><span>active runs</span></div>
        <div><b>{pending.length}</b><span>approvals</span></div>
        <div><b>{grants.length}</b><span>temporary grants</span></div>
        <div><b>{auditEvents.length}</b><span>audit events</span></div>
      </section>

      <section className="security-section">
        <header>
          <div><strong>Direct security tests</strong><small>These tests do not control the computer or execute a shell command.</small></div>
        </header>
        <div className="security-test-actions">
          <button type="button" onClick={props.onRunSafeAgentTest}>Run safe agent</button>
          <button type="button" onClick={props.onRunPermissionTest}>Test scoped approval</button>
          <button type="button" onClick={props.onRunInjectionTest}>Test injection guard</button>
          <button type="button" onClick={props.onRunSandboxTest}>Test sandbox boundary</button>
          <button type="button" onClick={props.onRunNativeProcessTest}>Test native process</button>
          <button type="button" onClick={props.onPickFolderScope}>Pick folder scope</button>
          <button type="button" onClick={props.onNormalizeDomainScope}>Normalize domain</button>
        </div>
        {testResult && <p className="security-test-result">{testResult}</p>}
      </section>

      <section className="security-section">
        <header>
          <div><strong>Pending approvals</strong><small>Check the exact command, path, or domain scope before approving.</small></div>
        </header>
        {pending.length === 0 && <p className="security-empty">No agent permission requests are waiting.</p>}
        <div className="security-pending-list">
          {pending.map(item => (
            <article key={item.request.requestId} className="security-pending-card">
              <div>
                <strong>{item.request.taskLabel || item.request.agentId}</strong>
                <small>{item.request.agentId} · {new Date(item.createdAt).toLocaleTimeString()}</small>
              </div>
              <p>{item.evaluation.approvalRequired.join(", ")}</p>
              <small className="security-scope-label">Scope: {scopeLabel(item.request.scope ?? null)}</small>
              <small>Expires: {new Date(item.expiresAt).toLocaleTimeString()}</small>
              <div className="security-card-actions">
                <button type="button" onClick={() => props.onApprovePendingOnce(item.request.requestId)}>Allow once</button>
                <button type="button" onClick={() => props.onApprovePendingTask(item.request.requestId)}>Allow for task</button>
                <button type="button" onClick={() => props.onApprovePendingSession(item.request.requestId)}>Allow for session</button>
                <button type="button" className="danger-quiet" onClick={() => props.onDenyPending(item.request.requestId)}>Deny</button>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="security-section">
        <header>
          <div><strong>Temporary grants</strong><small>One-time grants are consumed on retry, task grants end with that run, and all grants have an expiry time.</small></div>
          <button type="button" disabled={grants.length === 0} onClick={props.onRevokeSessionGrants}>Revoke all</button>
        </header>
        {grants.length === 0 && <p className="security-empty">No temporary grants are active.</p>}
        <div className="security-grant-list">
          {grants.map(grant => (
            <article key={grant.id} className="security-grant-card">
              <div><strong>{grant.agentId}</strong><span>{grant.lifetime}</span></div>
              <p>{grant.capabilities.join(", ")}</p>
              <small>Scope: {scopeLabel(grant.scope)}</small>
              {grant.runId && <small>Run: {grant.runId}</small>}
              <small>Expires: {new Date(grant.expiresAt).toLocaleTimeString()}</small>
              <button type="button" onClick={() => props.onRevokeGrant(grant.id)}>Revoke</button>
            </article>
          ))}
        </div>
      </section>

      <section className="security-section">
        <header>
          <div><strong>Capability policies</strong><small>Allow is automatic, Ask requires scoped approval, and Deny blocks the capability.</small></div>
          <button type="button" onClick={props.onResetPolicies}>Reset defaults</button>
        </header>
        <div className="security-policy-list">
          {policies.map(policy => (
            <label key={policy.capability} className={`security-policy-row risk-${policy.risk}`}>
              <span>
                <strong>{humanize(policy.capability)}</strong>
                <small>{policy.reason}</small>
                <em>{policy.risk} risk</em>
              </span>
              <select
                value={policy.decision}
                disabled={policy.capability === "secret-read" || policy.capability === "network-unrestricted"}
                onChange={event => props.onPolicyDecisionChange(policy.capability, event.target.value as PermissionDecision)}
                aria-label={`${policy.capability} permission`}
              >
                <option value="allow">Allow</option>
                <option value="ask">Ask</option>
                <option value="deny">Deny</option>
              </select>
            </label>
          ))}
        </div>
      </section>

      <section className="security-section">
        <header>
          <div><strong>Security audit</strong><small>Permission decisions, prompt-injection detections, sandbox decisions, emergency stops, and agent outcomes.</small></div>
          <button type="button" disabled={auditEvents.length === 0} onClick={props.onClearAudit}>Clear audit</button>
        </header>
        <div className="security-audit-list">
          {auditEvents.length === 0 && <p className="security-empty">No security events recorded yet.</p>}
          {auditEvents.slice(0, 100).map(event => (
            <article key={event.id} className={`security-audit-row outcome-${event.outcome}`}>
              <div><strong>{humanize(event.action)}</strong><span>{event.outcome}</span></div>
              <small>{new Date(event.at).toLocaleString()} · {event.category}{event.agentId ? ` · ${event.agentId}` : ""}</small>
              <p>{event.detail}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function humanize(value: string): string {
  return value.replace(/[-_]/g, " ").replace(/\b\w/g, character => character.toUpperCase());
}
