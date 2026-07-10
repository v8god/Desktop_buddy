import type { EmergencyStopState } from "../models/SecurityTypes";
import { NativeSecurityBridge } from "./NativeSecurityBridge";

type EmergencyStopListener = (state: EmergencyStopState) => void;
const STORAGE_KEY = "desktop-buddy-emergency-stop-v1";
const CLEAR_STATE: EmergencyStopState = { engaged: false, reason: null, engagedAt: null };

export class EmergencyStopService {
  private state: EmergencyStopState = loadState();
  private readonly listeners = new Set<EmergencyStopListener>();
  private readonly native = new NativeSecurityBridge();
  private initialized = false;

  async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    if (!this.native.available) return;
    try {
      this.syncFromNative(await this.native.getEmergencyStop());
    } catch {
      // The browser-only self-test environment uses the local fallback.
    }
  }

  getState(): EmergencyStopState {
    return this.state;
  }

  subscribe(listener: EmergencyStopListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  engage(reason = "Emergency stop engaged by user.", source = "frontend"): void {
    if (this.state.engaged) return;
    this.setLocal({ engaged: true, reason, engagedAt: Date.now() });
    if (this.native.available) {
      void this.native.setEmergencyStop(true, reason, source).then(state => this.syncFromNative(state)).catch(() => undefined);
    }
  }

  reset(source = "frontend"): void {
    this.setLocal(CLEAR_STATE);
    if (this.native.available) {
      void this.native.setEmergencyStop(false, null, source).then(state => this.syncFromNative(state)).catch(() => undefined);
    }
  }

  syncFromNative(state: EmergencyStopState): void {
    this.setLocal(state.engaged ? state : CLEAR_STATE);
  }

  assertClear(): void {
    if (this.state.engaged) throw new Error(this.state.reason ?? "Emergency stop is active.");
  }

  private setLocal(state: EmergencyStopState): void {
    this.state = state;
    this.persist();
    this.emit();
  }

  private persist(): void {
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch { /* fallback persistence is best-effort */ }
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.state);
  }
}

function loadState(): EmergencyStopState {
  try {
    if (typeof localStorage === "undefined") return CLEAR_STATE;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return CLEAR_STATE;
    const parsed = JSON.parse(raw) as Partial<EmergencyStopState>;
    return parsed.engaged === true
      ? { engaged: true, reason: typeof parsed.reason === "string" ? parsed.reason : "Emergency stop is active.", engagedAt: typeof parsed.engagedAt === "number" ? parsed.engagedAt : Date.now() }
      : CLEAR_STATE;
  } catch {
    return CLEAR_STATE;
  }
}
