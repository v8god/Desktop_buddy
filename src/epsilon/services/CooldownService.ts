import type { CompanionContextEvent, CompanionPreferences } from "../models/CompanionTypes";

interface CooldownDecision {
  readonly allowed: boolean;
  readonly reason: string | null;
}

const EVENT_COOLDOWNS_MS: Readonly<Partial<Record<CompanionContextEvent["type"], number>>> = {
  "battery-low": 45 * 60_000,
  "laptop-unplugged": 20 * 60_000,
  "wifi-disconnected": 20 * 60_000,
  "long-idle": 45 * 60_000,
  "typing-long": 60 * 60_000,
  "midnight": 20 * 60 * 60_000,
  "lunch-time": 20 * 60 * 60_000,
  "compile-finished": 3 * 60_000,
  "notification-received": 2 * 60_000,
  "ambient-animation": 2 * 60_000,
  "spontaneous-comment": 4 * 60_000,
};

export class CooldownService {
  private lastCommentAtMs = 0;
  private lastByType = new Map<CompanionContextEvent["type"], number>();
  private commentTimes: number[] = [];

  decide(
    event: CompanionContextEvent,
    preferences: CompanionPreferences,
    now: number,
    userTyping: boolean,
    willSpeak: boolean,
  ): CooldownDecision {
    if (event.force) return { allowed: true, reason: null };
    if (!preferences.enabled) return { allowed: false, reason: "Companion Mode is disabled." };
    if (preferences.sleepMode) return { allowed: false, reason: "Sleep mode is active." };
    if (isInsideSilentHours(new Date(now), preferences)) {
      return { allowed: false, reason: "Silent hours are active." };
    }
    if (userTyping && event.priority < 90) {
      return { allowed: false, reason: "The user is actively typing." };
    }

    const previousTypeAt = this.lastByType.get(event.type) ?? 0;
    const eventCooldown = EVENT_COOLDOWNS_MS[event.type] ?? 5 * 60_000;
    if (now - previousTypeAt < eventCooldown) {
      return { allowed: false, reason: `${event.type} is cooling down.` };
    }

    if (willSpeak) {
      this.commentTimes = this.commentTimes.filter(value => now - value < 60 * 60_000);
      if (preferences.maxCommentsPerHour <= 0 || this.commentTimes.length >= preferences.maxCommentsPerHour) {
        return { allowed: false, reason: "The hourly comment limit was reached." };
      }
      const spacing = preferences.conversationFrequency === "quiet"
        ? 25 * 60_000
        : preferences.conversationFrequency === "chatty"
          ? 4 * 60_000
          : 10 * 60_000;
      if (now - this.lastCommentAtMs < spacing) {
        return { allowed: false, reason: "The conversation-frequency cooldown is active." };
      }
    }

    return { allowed: true, reason: null };
  }

  record(event: CompanionContextEvent, now: number, spoken: boolean): void {
    this.lastByType.set(event.type, now);
    if (spoken) {
      this.lastCommentAtMs = now;
      this.commentTimes.push(now);
    }
  }

  commentsThisHour(now = Date.now()): number {
    this.commentTimes = this.commentTimes.filter(value => now - value < 60 * 60_000);
    return this.commentTimes.length;
  }
}

function isInsideSilentHours(date: Date, preferences: CompanionPreferences): boolean {
  if (!preferences.silentHoursEnabled) return false;
  const current = date.getHours() * 60 + date.getMinutes();
  const start = parseTime(preferences.silentHoursStart);
  const end = parseTime(preferences.silentHoursEnd);
  if (start === end) return true;
  return start < end ? current >= start && current < end : current >= start || current < end;
}

function parseTime(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}
