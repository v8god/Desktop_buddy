import type {
  AgentPermissionRequest,
  CapabilityPermissionPolicy,
  PermissionDecision,
  PermissionEvaluation,
  PermissionScope,
  ScopedPermissionGrant,
} from "../models/SecurityTypes";

const STORAGE_KEY = "desktop-buddy-security-policies-v1";
const HARD_DENY_CAPABILITIES = new Set(["secret-read", "network-unrestricted"]);
const SCOPED_CAPABILITIES: Readonly<Record<string, PermissionScope["kind"]>> = {
  "filesystem-read": "path",
  "filesystem-write": "path",
  "browser-control": "domain",
  "shell-execute": "command",
};
const GRANT_EXPIRY_MS = {
  once: 5 * 60_000,
  task: 30 * 60_000,
  session: 8 * 60 * 60_000,
} as const;
const DEFAULT_POLICIES: readonly CapabilityPermissionPolicy[] = [
  policy("text", "allow", "low", "Text generation is allowed inside the current task boundary."),
  policy("analysis", "allow", "low", "Local analysis does not control the computer."),
  policy("research", "allow", "medium", "Research is allowed only through a declared connector."),
  policy("writing", "allow", "low", "Writing produces task output but does not modify the computer by itself."),
  policy("memory-read", "allow", "medium", "Read access is limited to the task's scoped memory context."),
  policy("memory-write", "ask", "high", "Durable memory changes require explicit policy or approval."),
  policy("screen-capture", "ask", "high", "Screen content can contain private information."),
  policy("browser-control", "ask", "high", "Browser control is limited to approved domains."),
  policy("filesystem-read", "ask", "high", "File reads require an explicit path scope."),
  policy("filesystem-write", "ask", "critical", "File writes require an explicit path scope."),
  policy("shell-execute", "ask", "critical", "Shell commands require an explicit command scope."),
  policy("keyboard-control", "ask", "critical", "Synthetic keyboard input can perform actions in other applications."),
  policy("mouse-control", "ask", "critical", "Synthetic pointer input can perform actions in other applications."),
  policy("email-send", "ask", "critical", "Sending email has an external side effect."),
  policy("calendar-write", "ask", "high", "Calendar changes affect external accounts."),
  policy("secret-read", "deny", "critical", "Agents cannot request unrestricted secret access."),
  policy("network-unrestricted", "deny", "critical", "Unrestricted network access is outside the connector contract."),
];

type PolicyListener = () => void;

export class PermissionPolicyService {
  private readonly policies = new Map<string, CapabilityPermissionPolicy>();
  private readonly temporaryGrants = new Map<string, ScopedPermissionGrant>();
  private readonly listeners = new Set<PolicyListener>();

  constructor(policies: readonly CapabilityPermissionPolicy[] = DEFAULT_POLICIES) {
    for (const item of policies) this.policies.set(normalize(item.capability), item);
    for (const item of loadPersistedPolicies()) {
      const capability = normalize(item.capability);
      this.policies.set(capability, HARD_DENY_CAPABILITIES.has(capability) ? { ...item, decision: "deny" } : item);
    }
  }

  subscribe(listener: PolicyListener): () => void {
    this.listeners.add(listener);
    listener();
    return () => this.listeners.delete(listener);
  }

  listPolicies(): readonly CapabilityPermissionPolicy[] {
    return [...this.policies.values()].sort((a, b) => a.capability.localeCompare(b.capability));
  }

  listSessionGrants(): readonly string[] {
    this.purgeExpired();
    return [...this.temporaryGrants.values()]
      .filter(grant => grant.lifetime === "session")
      .map(grant => `${grant.agentId}::${grant.capabilities.join(",")}::${scopeLabel(grant.scope)}`)
      .sort();
  }

  listTemporaryGrants(): readonly ScopedPermissionGrant[] {
    this.purgeExpired();
    return [...this.temporaryGrants.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  setPolicy(policy: CapabilityPermissionPolicy): void {
    const capability = normalize(policy.capability);
    const safeDecision: PermissionDecision = HARD_DENY_CAPABILITIES.has(capability) ? "deny" : policy.decision;
    this.policies.set(capability, { ...policy, capability, decision: safeDecision });
    this.persist();
    this.emit();
  }

  setDecision(capability: string, decision: PermissionDecision): void {
    const key = normalize(capability);
    if (HARD_DENY_CAPABILITIES.has(key)) return;
    const existing = this.policies.get(key);
    if (!existing) return;
    this.setPolicy({ ...existing, decision });
  }

  resetDefaults(): void {
    this.policies.clear();
    for (const item of DEFAULT_POLICIES) this.policies.set(normalize(item.capability), item);
    this.persist();
    this.emit();
  }

  grantOnce(agentId: string, capabilities: readonly string[], scope: PermissionScope | null = null, runId: string | null = null): ScopedPermissionGrant {
    return this.createGrant(agentId, capabilities, scope, "once", runId);
  }

  grantForTask(agentId: string, capabilities: readonly string[], scope: PermissionScope | null, runId: string): ScopedPermissionGrant {
    return this.createGrant(agentId, capabilities, scope, "task", runId);
  }

  grantForSession(agentId: string, capabilities: readonly string[], scope: PermissionScope | null = null): ScopedPermissionGrant {
    return this.createGrant(agentId, capabilities, scope, "session", null);
  }

  revokeGrant(grantId: string): boolean {
    const removed = this.temporaryGrants.delete(grantId);
    if (removed) this.emit();
    return removed;
  }

  revokeSessionGrants(agentId?: string): void {
    if (!agentId) this.temporaryGrants.clear();
    else {
      for (const [grantId, grant] of this.temporaryGrants) {
        if (grant.agentId === agentId) this.temporaryGrants.delete(grantId);
      }
    }
    this.emit();
  }

  revokeRunGrants(runId: string): void {
    let changed = false;
    for (const [grantId, grant] of this.temporaryGrants) {
      if (grant.runId !== runId) continue;
      this.temporaryGrants.delete(grantId);
      changed = true;
    }
    if (changed) this.emit();
  }

  evaluate(request: AgentPermissionRequest): PermissionEvaluation {
    this.purgeExpired();
    const allowed: string[] = [];
    const approvalRequired: string[] = [];
    const denied: string[] = [];
    const reasons: string[] = [];
    const consumedGrantIds = new Set<string>();
    const requestScope = normalizeScope(request.scope ?? null);

    for (const rawCapability of request.capabilities) {
      const capability = normalize(rawCapability);
      const configured = this.policies.get(capability);
      const requiredScopeKind = SCOPED_CAPABILITIES[capability] ?? null;
      if (HARD_DENY_CAPABILITIES.has(capability)) {
        denied.push(capability);
        reasons.push(`${capability}: hard denied by the Desktop Buddy security boundary.`);
        continue;
      }

      const matchingGrant = this.findGrant(request.agentId, request.runId, capability, requestScope);
      if (matchingGrant) {
        allowed.push(capability);
        reasons.push(`${capability}: allowed by a ${matchingGrant.lifetime} grant scoped to ${scopeLabel(matchingGrant.scope)}.`);
        if (matchingGrant.lifetime === "once") consumedGrantIds.add(matchingGrant.id);
        continue;
      }

      const fallbackDecision = defaultDecision(request, capability);
      let decision = configured?.decision ?? fallbackDecision;
      if (requiredScopeKind && (!requestScope || requestScope.kind !== requiredScopeKind || requestScope.values.length === 0)) {
        decision = "ask";
        reasons.push(`${capability}: explicit ${requiredScopeKind} scope is required before approval.`);
      } else {
        reasons.push(`${capability}: ${configured?.reason ?? `No explicit policy exists; ${decision} was selected by the isolation boundary.`}`);
      }

      if (decision === "deny") denied.push(capability);
      else if (decision === "ask") approvalRequired.push(capability);
      else allowed.push(capability);
    }

    for (const grantId of consumedGrantIds) this.temporaryGrants.delete(grantId);
    if (consumedGrantIds.size > 0) this.emit();

    return {
      decision: denied.length > 0 ? "deny" : approvalRequired.length > 0 ? "ask" : "allow",
      allowed,
      approvalRequired,
      denied,
      reasons,
      scope: requestScope,
      consumedGrantIds: [...consumedGrantIds],
    };
  }

  private createGrant(
    agentId: string,
    capabilities: readonly string[],
    scope: PermissionScope | null,
    lifetime: ScopedPermissionGrant["lifetime"],
    runId: string | null,
  ): ScopedPermissionGrant {
    const normalizedCapabilities = [...new Set(capabilities.map(normalize).filter(Boolean))];
    if (normalizedCapabilities.length === 0) throw new Error("A permission grant must include at least one capability.");
    const normalizedScope = normalizeScope(scope);
    for (const capability of normalizedCapabilities) {
      if (HARD_DENY_CAPABILITIES.has(capability)) throw new Error(`${capability} cannot be granted.`);
      const requiredKind = SCOPED_CAPABILITIES[capability];
      if (requiredKind && (!normalizedScope || normalizedScope.kind !== requiredKind || normalizedScope.values.length === 0)) {
        throw new Error(`${capability} requires an explicit ${requiredKind} scope.`);
      }
    }
    if ((lifetime === "once" || lifetime === "task") && !runId) {
      throw new Error(`${lifetime} permission grants must be bound to a task run.`);
    }
    const createdAt = Date.now();
    const grant: ScopedPermissionGrant = {
      id: createId("grant"),
      agentId,
      capabilities: normalizedCapabilities,
      scope: normalizedScope,
      lifetime,
      remainingUses: lifetime === "once" ? 1 : null,
      runId: lifetime === "session" ? null : runId,
      createdAt,
      expiresAt: createdAt + GRANT_EXPIRY_MS[lifetime],
    };
    this.temporaryGrants.set(grant.id, grant);
    this.emit();
    return grant;
  }

  private findGrant(agentId: string, runId: string, capability: string, scope: PermissionScope | null): ScopedPermissionGrant | null {
    for (const grant of this.temporaryGrants.values()) {
      if (grant.agentId !== agentId || !grant.capabilities.includes(capability)) continue;
      if (grant.runId && grant.runId !== runId) continue;
      if (!scopeCovers(grant.scope, scope)) continue;
      return grant;
    }
    return null;
  }

  private purgeExpired(): void {
    const now = Date.now();
    let changed = false;
    for (const [grantId, grant] of this.temporaryGrants) {
      if (grant.expiresAt > now) continue;
      this.temporaryGrants.delete(grantId);
      changed = true;
    }
    if (changed) this.emit();
  }

  private persist(): void {
    safeSet(STORAGE_KEY, JSON.stringify(this.listPolicies()));
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

export function normalizeScope(scope: PermissionScope | null): PermissionScope | null {
  if (!scope || scope.kind === "none") return null;
  const values = [...new Set(scope.values.map(value => normalizeScopeValue(scope.kind, value)).filter(Boolean))];
  return values.length > 0
    ? { kind: scope.kind, values, access: scope.access, recursive: scope.recursive === true }
    : null;
}

export function scopeLabel(scope: PermissionScope | null): string {
  if (!scope) return "this agent/capability";
  return `${scope.kind}: ${scope.values.join(", ")}`;
}

function scopeCovers(grantScope: PermissionScope | null, requestScope: PermissionScope | null): boolean {
  if (!grantScope) return requestScope === null;
  if (!requestScope || grantScope.kind !== requestScope.kind) return false;
  if (grantScope.access && requestScope.access && grantScope.access !== requestScope.access) return false;
  if (grantScope.kind === "domain") {
    return requestScope.values.every(requested => grantScope.values.some(granted => domainCovers(granted, requested)));
  }
  if (grantScope.kind === "path") {
    return requestScope.values.every(requested => grantScope.values.some(granted => pathCovers(granted, requested, grantScope.recursive === true)));
  }
  return requestScope.values.every(requested => grantScope.values.includes(requested));
}

function domainCovers(granted: string, requested: string): boolean {
  return requested === granted || requested.endsWith(`.${granted}`);
}

function pathCovers(granted: string, requested: string, recursive: boolean): boolean {
  if (requested === granted) return true;
  return recursive && requested.startsWith(granted.endsWith("/") ? granted : `${granted}/`);
}

function normalizeScopeValue(kind: PermissionScope["kind"], value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (kind === "domain") {
    try {
      return new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`).hostname.toLocaleLowerCase();
    } catch {
      return trimmed.toLocaleLowerCase().replace(/^\.+|\.+$/gu, "");
    }
  }
  if (kind === "path") return trimmed.replace(/\\/gu, "/").replace(/\/+$/gu, "").toLocaleLowerCase();
  return trimmed.replace(/\s+/gu, " ").toLocaleLowerCase();
}

function policy(
  capability: string,
  decision: PermissionDecision,
  risk: CapabilityPermissionPolicy["risk"],
  reason: string,
): CapabilityPermissionPolicy {
  return { capability, decision, risk, reason };
}

function defaultDecision(request: AgentPermissionRequest, capability: string): PermissionDecision {
  if (/^(?:secret-read|secret-enumerate|credential-read|credential-enumerate|token-read|password-read)$/iu.test(capability)) return "deny";
  if (/write|delete|execute|control|send|capture/iu.test(capability)) return "ask";
  return request.isolation === "trusted-in-process" ? "allow" : "ask";
}

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/gu, "-");
}

function loadPersistedPolicies(): CapabilityPermissionPolicy[] {
  try {
    const raw = safeGet(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isPolicy);
  } catch {
    return [];
  }
}

function isPolicy(value: unknown): value is CapabilityPermissionPolicy {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<CapabilityPermissionPolicy>;
  return typeof item.capability === "string"
    && ["allow", "ask", "deny"].includes(item.decision ?? "")
    && ["low", "medium", "high", "critical"].includes(item.risk ?? "")
    && typeof item.reason === "string";
}

function createId(prefix: string): string {
  try { return `${prefix}-${crypto.randomUUID()}`; }
  catch { return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
}

function safeGet(key: string): string | null {
  try { return typeof localStorage === "undefined" ? null : localStorage.getItem(key); } catch { return null; }
}

function safeSet(key: string, value: string): void {
  try { if (typeof localStorage !== "undefined") localStorage.setItem(key, value); } catch { /* ignore storage failure */ }
}
