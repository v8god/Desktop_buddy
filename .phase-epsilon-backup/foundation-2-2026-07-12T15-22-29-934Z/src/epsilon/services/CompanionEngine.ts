import { DEFAULT_COMPANION_PREFERENCES } from "../config/CompanionDefaults";
import type {
  CompanionContextEvent,
  CompanionEngineSnapshot,
  CompanionEventType,
  CompanionPreferences,
  DesktopAwarenessSnapshot,
} from "../models/CompanionTypes";
import { ContextDetector } from "./ContextDetector";
import { DesktopAwarenessService } from "./DesktopAwarenessService";
import { LocalEventLibrary } from "./LocalEventLibrary";
import { WeightedEventScheduler } from "./WeightedEventScheduler";

type EngineListener = (snapshot: CompanionEngineSnapshot) => void;

export class CompanionEngine {
  private readonly awareness: DesktopAwarenessService;
  private readonly detector = new ContextDetector();
  private readonly scheduler = new WeightedEventScheduler();
  private readonly library = new LocalEventLibrary();
  private listeners = new Set<EngineListener>();
  private unsubscribeAwareness: (() => void) | null = null;
  private ambientTimer: number | null = null;
  private preferences: CompanionPreferences;
  private pendingEvents: CompanionContextEvent[] = [];
  private snapshot: CompanionEngineSnapshot;

  constructor(preferences: CompanionPreferences = DEFAULT_COMPANION_PREFERENCES) {
    this.preferences = preferences;
    this.awareness = new DesktopAwarenessService(preferences);
    this.snapshot = {
      started: false,
      preferences,
      awareness: this.awareness.getSnapshot(),
      lastReaction: null,
      lastSuppressedReason: null,
      commentsThisHour: 0,
      pendingEventCount: 0,
    };
  }

  getSnapshot(): CompanionEngineSnapshot {
    return this.snapshot;
  }

  subscribe(listener: EngineListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (this.snapshot.started) return;
    this.unsubscribeAwareness = this.awareness.subscribe(snapshot => this.handleAwareness(snapshot));
    this.awareness.start();
    this.resetAmbientTimer();
    this.patch({ started: true });
  }

  stop(): void {
    this.unsubscribeAwareness?.();
    this.unsubscribeAwareness = null;
    this.awareness.stop();
    if (this.ambientTimer !== null) window.clearInterval(this.ambientTimer);
    this.ambientTimer = null;
    this.patch({ started: false });
  }

  dispose(): void {
    this.stop();
    this.listeners.clear();
  }

  updatePreferences(preferences: CompanionPreferences): void {
    this.preferences = preferences;
    this.awareness.updatePreferences(preferences);
    this.resetAmbientTimer();
    this.patch({ preferences });
  }

  updateIdleStage(stage: "active" | "sleepy" | "sleep"): void {
    this.awareness.updateIdleMs(stage === "sleep" ? 300_000 : stage === "sleepy" ? 120_000 : 0);
  }

  updateIdleMs(idleMs: number): void {
    this.awareness.updateIdleMs(idleMs);
  }

  updateKeyboardActivity(active: boolean): void {
    this.awareness.updateKeyboardActivity(active);
  }

  noteMouseActivity(): void {
    this.awareness.noteMouseActivity();
  }

  ingestExternalEvent(type: CompanionEventType, detail?: string): void {
    this.enqueue({
      id: `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      occurredAtMs: Date.now(),
      priority: type === "compile-finished" ? 70 : 50,
      category: type,
      detail,
    });
  }

  triggerTestEvent(type: CompanionEventType): void {
    const metadata = type === "battery-low" ? { percentage: 10 } : undefined;
    this.enqueue({
      id: `test-${type}-${Date.now()}`,
      type,
      occurredAtMs: Date.now(),
      priority: 100,
      category: `test-${type}`,
      detail: "Manual Epsilon validator event",
      metadata,
      force: true,
    });
  }

  private handleAwareness(awareness: DesktopAwarenessSnapshot): void {
    const events = this.detector.detect(awareness, this.preferences);
    this.snapshot = { ...this.snapshot, awareness };
    if (events.length > 0) this.pendingEvents.push(...events);
    this.evaluate();
  }

  private enqueue(event: CompanionContextEvent): void {
    this.pendingEvents.push(event);
    this.evaluate();
  }

  private evaluate(): void {
    if (this.pendingEvents.length === 0) {
      this.patch({ pendingEventCount: 0, commentsThisHour: this.scheduler.commentsThisHour() });
      return;
    }
    const result = this.scheduler.choose(
      this.pendingEvents,
      this.preferences,
      this.snapshot.awareness,
      event => this.library.willSpeak(event, this.preferences),
    );
    if (!result.event) {
      this.pendingEvents = [];
      this.patch({
        lastSuppressedReason: result.suppressedReason,
        pendingEventCount: 0,
        commentsThisHour: this.scheduler.commentsThisHour(),
      });
      return;
    }

    this.pendingEvents = this.pendingEvents.filter(event => event.id !== result.event?.id);
    const reaction = this.library.resolve(result.event, this.preferences);
    if (!reaction) {
      this.patch({
        lastSuppressedReason: "This context requires the later Epsilon AI-context bridge.",
        pendingEventCount: this.pendingEvents.length,
      });
      return;
    }

    this.scheduler.record(result.event, reaction.delivery === "comment");
    this.patch({
      lastReaction: reaction,
      lastSuppressedReason: null,
      pendingEventCount: this.pendingEvents.length,
      commentsThisHour: this.scheduler.commentsThisHour(),
    });
  }

  private resetAmbientTimer(): void {
    if (typeof window === "undefined") return;
    if (this.ambientTimer !== null) window.clearInterval(this.ambientTimer);
    this.ambientTimer = null;
    const minutes = this.preferences.randomAnimationFrequencyMinutes;
    if (!this.preferences.enabled || minutes <= 0) return;
    this.ambientTimer = window.setInterval(
      () => this.ingestExternalEvent("ambient-animation"),
      minutes * 60_000,
    );
  }

  private patch(patch: Partial<CompanionEngineSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener(this.snapshot);
  }
}
