import type { SecurityAuditEvent } from "../models/SecurityTypes";
import { NativeSecurityBridge } from "./NativeSecurityBridge";

const STORAGE_KEY = "desktop-buddy-security-audit-v1";
type AuditListener = () => void;

export class SecurityAuditService {
  private readonly events: SecurityAuditEvent[] = loadAuditEvents();
  private readonly listeners = new Set<AuditListener>();
  private readonly native = new NativeSecurityBridge();
  private initialized = false;

  async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    if (!this.native.available) return;
    try {
      const snapshot = await this.native.initialize();
      this.replaceFromNative(snapshot.auditEvents);
    } catch {
      // The browser-only self-test environment uses the local fallback.
    }
  }

  async refreshFromNative(): Promise<void> {
    if (!this.native.available) return;
    try {
      this.replaceFromNative(await this.native.listAudit(500));
    } catch {
      // Native audit refresh is best-effort; keep the local fallback visible.
    }
  }

  subscribe(listener: AuditListener): () => void {
    this.listeners.add(listener);
    listener();
    return () => this.listeners.delete(listener);
  }

  record(event: Omit<SecurityAuditEvent, "id" | "at">): SecurityAuditEvent {
    const saved: SecurityAuditEvent = {
      ...event,
      id: createId("security-audit"),
      at: Date.now(),
    };
    this.events.unshift(saved);
    this.events.splice(500);
    this.persistFallback();
    this.emit();
    if (this.native.available) {
      void this.native.appendAudit(saved).then(nativeSaved => {
        const index = this.events.findIndex(item => item.id === saved.id);
        if (index >= 0) this.events[index] = nativeSaved;
        this.emit();
      }).catch(() => undefined);
    }
    return saved;
  }

  list(limit = 200): readonly SecurityAuditEvent[] {
    return this.events.slice(0, Math.max(1, Math.min(500, limit)));
  }

  clear(): void {
    this.events.length = 0;
    this.persistFallback();
    this.emit();
    if (this.native.available) void this.native.clearAudit().catch(() => undefined);
  }

  private replaceFromNative(nativeEvents: readonly SecurityAuditEvent[]): void {
    this.events.splice(0, this.events.length, ...dedupe([...nativeEvents, ...this.events]));
    this.persistFallback();
    this.emit();
  }

  private persistFallback(): void {
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, JSON.stringify(this.events));
    } catch { /* fallback persistence is best-effort */ }
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

function loadAuditEvents(): SecurityAuditEvent[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isAuditEvent).slice(0, 500);
  } catch {
    return [];
  }
}

function isAuditEvent(value: unknown): value is SecurityAuditEvent {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<SecurityAuditEvent>;
  return typeof item.id === "string" && typeof item.at === "number"
    && typeof item.category === "string" && typeof item.action === "string"
    && typeof item.outcome === "string" && typeof item.detail === "string";
}

function dedupe(events: readonly SecurityAuditEvent[]): SecurityAuditEvent[] {
  const seen = new Set<string>();
  return [...events]
    .sort((left, right) => (right.sequence ?? 0) - (left.sequence ?? 0) || right.at - left.at)
    .filter(event => !seen.has(event.id) && Boolean(seen.add(event.id)))
    .slice(0, 500);
}

function createId(prefix: string): string {
  try { return `${prefix}-${crypto.randomUUID()}`; }
  catch { return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
}
