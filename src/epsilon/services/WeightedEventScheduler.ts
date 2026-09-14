import type {
  CompanionContextEvent,
  CompanionPreferences,
  DesktopAwarenessSnapshot,
} from "../models/CompanionTypes";
import { CooldownService } from "./CooldownService";

export interface ScheduledEventResult {
  readonly event: CompanionContextEvent | null;
  readonly suppressedReason: string | null;
}

export class WeightedEventScheduler {
  private readonly cooldowns = new CooldownService();

  choose(
    events: readonly CompanionContextEvent[],
    preferences: CompanionPreferences,
    awareness: DesktopAwarenessSnapshot,
    willSpeak: (event: CompanionContextEvent) => boolean,
  ): ScheduledEventResult {
    if (events.length === 0) return { event: null, suppressedReason: null };
    const sorted = [...events].sort((left, right) => right.priority - left.priority || left.occurredAtMs - right.occurredAtMs);
    let lastReason: string | null = null;
    for (const event of sorted) {
      const decision = this.cooldowns.decide(
        event,
        preferences,
        event.occurredAtMs,
        awareness.keyboardActive,
        willSpeak(event),
      );
      if (decision.allowed) return { event, suppressedReason: null };
      lastReason = decision.reason;
    }
    return { event: null, suppressedReason: lastReason };
  }

  record(event: CompanionContextEvent, spoken: boolean): void {
    this.cooldowns.record(event, event.occurredAtMs, spoken);
  }

  commentsThisHour(now = Date.now()): number {
    return this.cooldowns.commentsThisHour(now);
  }
}
