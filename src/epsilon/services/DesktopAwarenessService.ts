import { invoke } from "@tauri-apps/api/core";

import type {
  CompanionPreferences,
  DesktopAwarenessSnapshot,
  NativeDesktopSnapshot,
} from "../models/CompanionTypes";
import { classifyApplication } from "./ApplicationClassifier";

type AwarenessListener = (snapshot: DesktopAwarenessSnapshot) => void;

const POLL_INTERVAL_MS = 4_000;
const ACTIVE_WINDOW_TITLE_LIMIT = 180;

export class DesktopAwarenessService {
  private listeners = new Set<AwarenessListener>();
  private timer: number | null = null;
  private started = false;
  private preferences: CompanionPreferences;
  private idleMs = 0;
  private keyboardActive = false;
  private mouseActive = false;
  private activityClearTimer: number | null = null;
  private snapshot: DesktopAwarenessSnapshot = makeInitialSnapshot();

  constructor(preferences: CompanionPreferences) {
    this.preferences = preferences;
  }

  getSnapshot(): DesktopAwarenessSnapshot {
    return this.snapshot;
  }

  subscribe(listener: AwarenessListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  updatePreferences(preferences: CompanionPreferences): void {
    this.preferences = preferences;
    if (preferences.privacyMode === "paused" || !preferences.screenAwarenessEnabled) {
      this.snapshot = {
        ...this.snapshot,
        activeApplication: null,
        activeWindowTitle: null,
        applicationType: "unknown",
      };
      this.emit();
    }
  }

  updateIdleMs(idleMs: number): void {
    const next = Math.max(0, Math.round(idleMs));
    if (next + 750 < this.idleMs && !this.keyboardActive) this.noteMouseActivity();
    this.idleMs = next;
    this.updateClockOnly();
  }

  updateKeyboardActivity(active: boolean): void {
    this.keyboardActive = active;
    this.refreshActivityFlags();
  }

  noteMouseActivity(): void {
    this.mouseActive = true;
    this.refreshActivityFlags();
  }

  start(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    window.addEventListener("online", this.handleNetworkChange);
    window.addEventListener("offline", this.handleNetworkChange);
    window.addEventListener("pointerdown", this.handlePointerActivity, { capture: true });
    window.addEventListener("pointermove", this.handlePointerActivity, { capture: true });
    void this.poll();
    this.timer = window.setInterval(() => void this.poll(), POLL_INTERVAL_MS);
  }

  stop(): void {
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.handleNetworkChange);
      window.removeEventListener("offline", this.handleNetworkChange);
      window.removeEventListener("pointerdown", this.handlePointerActivity, { capture: true });
      window.removeEventListener("pointermove", this.handlePointerActivity, { capture: true });
      if (this.timer !== null) window.clearInterval(this.timer);
      if (this.activityClearTimer !== null) window.clearTimeout(this.activityClearTimer);
    }
    this.timer = null;
    this.activityClearTimer = null;
    this.started = false;
  }

  private readonly handleNetworkChange = () => void this.poll();
  private readonly handlePointerActivity = () => this.noteMouseActivity();

  private refreshActivityFlags(): void {
    this.snapshot = {
      ...this.snapshot,
      idleMs: this.preferences.observeActivity ? this.idleMs : 0,
      keyboardActive: this.preferences.observeActivity && this.keyboardActive,
      mouseActive: this.preferences.observeActivity && this.mouseActive,
      capturedAtMs: Date.now(),
    };
    this.emit();
    if (this.activityClearTimer !== null) window.clearTimeout(this.activityClearTimer);
    this.activityClearTimer = window.setTimeout(() => {
      this.mouseActive = false;
      if (!this.keyboardActive) {
        this.snapshot = { ...this.snapshot, mouseActive: false, capturedAtMs: Date.now() };
        this.emit();
      }
    }, 2_500);
  }

  private updateClockOnly(): void {
    const now = new Date();
    this.snapshot = {
      ...this.snapshot,
      capturedAtMs: now.getTime(),
      idleMs: this.preferences.observeActivity ? this.idleMs : 0,
      keyboardActive: this.preferences.observeActivity && this.keyboardActive,
      mouseActive: this.preferences.observeActivity && this.mouseActive,
      online: typeof navigator === "undefined" ? true : navigator.onLine,
      localHour: now.getHours(),
      localMinute: now.getMinutes(),
    };
    this.emit();
  }

  private async poll(): Promise<void> {
    const now = new Date();
    const base: DesktopAwarenessSnapshot = {
      ...this.snapshot,
      capturedAtMs: now.getTime(),
      idleMs: this.preferences.observeActivity ? this.idleMs : 0,
      keyboardActive: this.preferences.observeActivity && this.keyboardActive,
      mouseActive: this.preferences.observeActivity && this.mouseActive,
      online: typeof navigator === "undefined" ? true : navigator.onLine,
      localHour: now.getHours(),
      localMinute: now.getMinutes(),
    };

    if (!this.preferences.screenAwarenessEnabled || this.preferences.privacyMode === "paused") {
      this.snapshot = {
        ...base,
        activeApplication: null,
        activeWindowTitle: null,
        applicationType: "unknown",
        idleMs: this.preferences.privacyMode === "paused" ? 0 : base.idleMs,
        keyboardActive: this.preferences.privacyMode === "paused" ? false : base.keyboardActive,
        mouseActive: this.preferences.privacyMode === "paused" ? false : base.mouseActive,
        batteryPercent: this.preferences.privacyMode === "paused" ? null : base.batteryPercent,
        charging: this.preferences.privacyMode === "paused" ? null : base.charging,
        wifiConnected: this.preferences.privacyMode === "paused" ? null : base.wifiConnected,
        wifiName: this.preferences.privacyMode === "paused" ? null : base.wifiName,
        nativeAvailable: false,
        lastNativeError: null,
      };
      this.emit();
      return;
    }

    try {
      const native = await invoke<NativeDesktopSnapshot>("epsilon_get_desktop_snapshot");
      const allowApplication = this.preferences.observeApplication;
      const allowTitle = allowApplication
        && this.preferences.observeWindowTitles
        && this.preferences.privacyMode === "window-titles";
      const application = allowApplication ? clean(native.activeApplication, 120) : null;
      this.snapshot = {
        ...base,
        activeApplication: application,
        activeWindowTitle: allowTitle ? clean(native.activeWindowTitle, ACTIVE_WINDOW_TITLE_LIMIT) : null,
        applicationType: classifyApplication(application),
        batteryPercent: this.preferences.observeBattery ? native.batteryPercent : null,
        charging: this.preferences.observeBattery ? native.charging : null,
        wifiConnected: this.preferences.observeConnectivity ? native.wifiConnected : null,
        wifiName: this.preferences.observeConnectivity ? clean(native.wifiName, 80) : null,
        nativeAvailable: true,
        lastNativeError: null,
      };
    } catch (caught) {
      this.snapshot = {
        ...base,
        activeApplication: null,
        activeWindowTitle: null,
        applicationType: "unknown",
        batteryPercent: null,
        charging: null,
        wifiConnected: null,
        wifiName: null,
        nativeAvailable: false,
        lastNativeError: caught instanceof Error ? caught.message : String(caught),
      };
    }
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.snapshot);
  }
}

function makeInitialSnapshot(): DesktopAwarenessSnapshot {
  const now = new Date();
  return {
    capturedAtMs: now.getTime(),
    activeApplication: null,
    activeWindowTitle: null,
    applicationType: "unknown",
    idleMs: 0,
    keyboardActive: false,
    mouseActive: false,
    batteryPercent: null,
    charging: null,
    wifiConnected: null,
    wifiName: null,
    online: typeof navigator === "undefined" ? true : navigator.onLine,
    localHour: now.getHours(),
    localMinute: now.getMinutes(),
    nativeAvailable: false,
    lastNativeError: null,
  };
}

function clean(value: string | null, maximum: number): string | null {
  const normalized = value?.replace(/\s+/gu, " ").trim();
  return normalized ? normalized.slice(0, maximum) : null;
}
