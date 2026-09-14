import { DEFAULT_COMPANION_PREFERENCES } from "../config/CompanionDefaults";
import type {
  CompanionContextEvent,
  CompanionEngineSnapshot,
  CompanionEventType,
  CompanionPreferences,
  CompanionReaction,
  DesktopAwarenessSnapshot,
} from "../models/CompanionTypes";
import {
  buildMemoryFallbackReaction,
  DisabledAIContextGenerator,
  type AIContextGenerator,
} from "./AIContextGenerator";
import { ContextDetector } from "./ContextDetector";
import { DesktopAwarenessService } from "./DesktopAwarenessService";
import { LocalEventLibrary } from "./LocalEventLibrary";
import {
  EmptyRelationshipMemoryAdapter,
  type RelationshipMemoryAdapter,
} from "./RelationshipMemoryAdapter";
import { sanitizeCompanionContext } from "./PrivacyContextSanitizer";
import { WeightedEventScheduler } from "./WeightedEventScheduler";

type EngineListener = (snapshot: CompanionEngineSnapshot) => void;

export interface CompanionIntelligenceDependencies {
  readonly aiContextGenerator?: AIContextGenerator;
  readonly relationshipMemoryAdapter?: RelationshipMemoryAdapter;
}

export class CompanionEngine {
  private readonly awareness: DesktopAwarenessService;
  private readonly detector = new ContextDetector();
  private readonly scheduler = new WeightedEventScheduler();
  private readonly library = new LocalEventLibrary();
  private readonly aiContextGenerator: AIContextGenerator;
  private readonly relationshipMemoryAdapter: RelationshipMemoryAdapter;
  private listeners = new Set<EngineListener>();
  private unsubscribeAwareness: (() => void) | null = null;
  private ambientTimer: number | null = null;
  private preferences: CompanionPreferences;
  private pendingEvents: CompanionContextEvent[] = [];
  private snapshot: CompanionEngineSnapshot;
  private evaluating = false;
  private evaluateAgain = false;
  private aiCommentTimes: number[] = [];
  private aiBackoffUntilMs = 0;

  constructor(
    preferences: CompanionPreferences = DEFAULT_COMPANION_PREFERENCES,
    dependencies: CompanionIntelligenceDependencies = {},
  ) {
    this.preferences = preferences;
    this.awareness = new DesktopAwarenessService(preferences);
    this.aiContextGenerator = dependencies.aiContextGenerator ?? new DisabledAIContextGenerator();
    this.relationshipMemoryAdapter = dependencies.relationshipMemoryAdapter ?? new EmptyRelationshipMemoryAdapter();
    this.snapshot = {
      started: false,
      preferences,
      awareness: this.awareness.getSnapshot(),
      lastReaction: null,
      lastSuppressedReason: null,
      commentsThisHour: 0,
      aiCommentsThisHour: 0,
      pendingEventCount: 0,
      intelligenceBusy: false,
      lastIntelligenceError: null,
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
    this.patch({ preferences, aiCommentsThisHour: this.aiCommentsThisHour() });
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
    let metadata: Readonly<Record<string, string | number | boolean | null>> | undefined;
    if (type === "battery-low") {
      metadata = { percentage: 10 };
    } else if (type === "application-context") {
      metadata = {
        application: this.snapshot.awareness.activeApplication ?? "Visual Studio Code",
        applicationType: this.snapshot.awareness.applicationType === "unknown" ? "code" : this.snapshot.awareness.applicationType,
        windowTitle: this.snapshot.awareness.activeWindowTitle,
        dwellMinutes: this.preferences.applicationContextDelayMinutes,
      };
    }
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
    this.requestEvaluation();
  }

  private enqueue(event: CompanionContextEvent): void {
    this.pendingEvents.push(event);
    this.requestEvaluation();
  }

  private requestEvaluation(): void {
    if (this.evaluating) {
      this.evaluateAgain = true;
      return;
    }
    void this.evaluatePending();
  }

  private async evaluatePending(): Promise<void> {
    if (this.evaluating) return;
    this.evaluating = true;
    this.patch({ intelligenceBusy: true });
    try {
      do {
        this.evaluateAgain = false;
        await this.evaluateOne();
      } while (this.evaluateAgain || this.pendingEvents.length > 0);
    } finally {
      this.evaluating = false;
      this.patch({
        intelligenceBusy: false,
        pendingEventCount: this.pendingEvents.length,
        commentsThisHour: this.scheduler.commentsThisHour(),
        aiCommentsThisHour: this.aiCommentsThisHour(),
      });
    }
  }

  private async evaluateOne(): Promise<void> {
    if (this.pendingEvents.length === 0) return;
    const result = this.scheduler.choose(
      this.pendingEvents,
      this.preferences,
      this.snapshot.awareness,
      event => this.library.willSpeak(event, this.preferences),
    );
    if (!result.event) {
      this.pendingEvents = [];
      this.patch({ lastSuppressedReason: result.suppressedReason, pendingEventCount: 0 });
      return;
    }

    const selected = result.event;
    this.pendingEvents = this.pendingEvents.filter(event => event.id !== selected.id);
    const localReaction = this.library.resolve(selected, this.preferences);
    if (localReaction) {
      this.publishReaction(selected, localReaction);
      return;
    }

    if (selected.type !== "application-context") {
      this.patch({
        lastSuppressedReason: "No safe local reaction exists for this context.",
        pendingEventCount: this.pendingEvents.length,
      });
      return;
    }

    const context = sanitizeCompanionContext(selected, this.snapshot.awareness, this.preferences);
    if (!context) {
      this.patch({ lastSuppressedReason: "Application context was blocked by privacy settings." });
      return;
    }

    const memories = this.preferences.relationshipMemoryEnabled
      ? await this.relationshipMemoryAdapter.findRelevantFacts(context.memoryQuery, 3)
      : [];
    let reaction: CompanionReaction | null = null;
    if (this.canUseAI(selected.occurredAtMs)) {
      try {
        reaction = await this.aiContextGenerator.generate(
          selected,
          this.snapshot.awareness,
          this.preferences,
          memories,
        );
        if (reaction) {
          this.recordAIComment();
          this.patch({ lastIntelligenceError: null });
        }
      } catch (caught) {
        this.aiBackoffUntilMs = Date.now() + 10 * 60_000;
        this.patch({ lastIntelligenceError: caught instanceof Error ? caught.message : String(caught) });
      }
    }

    if (!reaction && memories.length > 0) {
      reaction = buildMemoryFallbackReaction(selected, memories[0], this.preferences);
    }
    if (!reaction) {
      this.patch({
        lastSuppressedReason: this.aiUnavailableReason(),
        pendingEventCount: this.pendingEvents.length,
      });
      return;
    }
    this.publishReaction(selected, reaction);
  }

  private publishReaction(event: CompanionContextEvent, reaction: CompanionReaction): void {
    this.scheduler.record(event, reaction.delivery === "comment");
    this.patch({
      lastReaction: reaction,
      lastSuppressedReason: null,
      pendingEventCount: this.pendingEvents.length,
      commentsThisHour: this.scheduler.commentsThisHour(),
      aiCommentsThisHour: this.aiCommentsThisHour(),
    });
  }

  private canUseAI(now: number): boolean {
    if (!this.preferences.aiContextEnabled || this.preferences.aiContextMaxPerHour <= 0) return false;
    if (now < this.aiBackoffUntilMs || !this.aiContextGenerator.available()) return false;
    return this.aiCommentsThisHour(now) < this.preferences.aiContextMaxPerHour;
  }

  private recordAIComment(now = Date.now()): void {
    this.aiCommentTimes = this.aiCommentTimes.filter(value => now - value < 60 * 60_000);
    this.aiCommentTimes.push(now);
  }

  private aiCommentsThisHour(now = Date.now()): number {
    this.aiCommentTimes = this.aiCommentTimes.filter(value => now - value < 60 * 60_000);
    return this.aiCommentTimes.length;
  }

  private aiUnavailableReason(): string {
    if (this.preferences.relationshipMemoryEnabled && !this.preferences.aiContextEnabled) {
      return "No relevant confirmed relationship memory was found.";
    }
    if (!this.preferences.aiContextEnabled) return "AI context wording is disabled.";
    if (!this.aiContextGenerator.available()) return "No configured AI provider route is available.";
    if (Date.now() < this.aiBackoffUntilMs) return "AI context is temporarily cooling down after an error.";
    if (this.aiCommentsThisHour() >= this.preferences.aiContextMaxPerHour) return "The AI context hourly limit was reached.";
    return "The context generator chose to stay quiet.";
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
