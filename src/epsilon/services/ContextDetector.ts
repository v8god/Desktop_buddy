import type {
  CompanionContextEvent,
  CompanionEventType,
  CompanionPreferences,
  DesktopAwarenessSnapshot,
} from "../models/CompanionTypes";

export class ContextDetector {
  private previous: DesktopAwarenessSnapshot | null = null;
  private typingStartedAtMs: number | null = null;
  private longTypingReported = false;
  private longIdleReported = false;
  private lastMidnightDay = "";
  private lastLunchDay = "";
  private activeContextKey = "";
  private activeContextStartedAtMs = 0;
  private reportedContextKey = "";

  detect(snapshot: DesktopAwarenessSnapshot, preferences: CompanionPreferences): CompanionContextEvent[] {
    const now = snapshot.capturedAtMs;
    const events: CompanionContextEvent[] = [];
    const previous = this.previous;

    if (preferences.observeBattery && previous) {
      if (snapshot.batteryPercent !== null
        && snapshot.batteryPercent <= 15
        && (previous.batteryPercent === null || previous.batteryPercent > 15)) {
        events.push(event("battery-low", now, 95, "power", `${snapshot.batteryPercent}%`, {
          percentage: snapshot.batteryPercent,
        }));
      }
      if (previous.charging === true && snapshot.charging === false) {
        events.push(event("laptop-unplugged", now, 72, "power"));
      }
    }

    if (preferences.observeConnectivity && previous
      && previous.wifiConnected === true && snapshot.wifiConnected === false) {
      events.push(event("wifi-disconnected", now, 82, "network"));
    }

    if (preferences.observeActivity) {
      const longIdleMs = preferences.idleTimerMinutes * 60_000;
      if (snapshot.idleMs >= longIdleMs && !this.longIdleReported) {
        this.longIdleReported = true;
        events.push(event("long-idle", now, 45, "activity", undefined, { idleMs: snapshot.idleMs }));
      } else if (snapshot.idleMs < Math.max(10_000, longIdleMs / 2)) {
        this.longIdleReported = false;
      }

      if (snapshot.keyboardActive) {
        this.typingStartedAtMs ??= now;
        if (!this.longTypingReported && now - this.typingStartedAtMs >= 40 * 60_000) {
          this.longTypingReported = true;
          events.push(event("typing-long", now, 58, "wellbeing", undefined, { durationMinutes: 40 }));
        }
      } else if (this.typingStartedAtMs !== null && now - this.typingStartedAtMs > 15_000) {
        this.typingStartedAtMs = null;
        this.longTypingReported = false;
      }
    }

    const date = new Date(now);
    const day = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
    if (snapshot.localHour === 0 && snapshot.localMinute <= 4 && this.lastMidnightDay !== day) {
      this.lastMidnightDay = day;
      events.push(event("midnight", now, 36, "time"));
    }
    if (snapshot.localHour === 13 && snapshot.localMinute <= 9 && this.lastLunchDay !== day) {
      this.lastLunchDay = day;
      events.push(event("lunch-time", now, 32, "time"));
    }

    const contextEvent = this.detectApplicationContext(snapshot, preferences);
    if (contextEvent) events.push(contextEvent);

    this.previous = snapshot;
    return events;
  }

  private detectApplicationContext(
    snapshot: DesktopAwarenessSnapshot,
    preferences: CompanionPreferences,
  ): CompanionContextEvent | null {
    if (!preferences.applicationContextReactionsEnabled
      || !preferences.observeApplication
      || !preferences.screenAwarenessEnabled
      || preferences.privacyMode === "paused"
      || snapshot.keyboardActive
      || !snapshot.activeApplication
      || snapshot.applicationType === "unknown"
      || isDesktopBuddy(snapshot.activeApplication)) {
      this.activeContextKey = "";
      this.activeContextStartedAtMs = 0;
      return null;
    }

    const titleKey = preferences.privacyMode === "window-titles" && preferences.observeWindowTitles
      ? snapshot.activeWindowTitle ?? ""
      : "";
    const contextKey = `${snapshot.applicationType}|${snapshot.activeApplication}|${titleKey}`.toLocaleLowerCase();
    if (contextKey !== this.activeContextKey) {
      this.activeContextKey = contextKey;
      this.activeContextStartedAtMs = snapshot.capturedAtMs;
      return null;
    }
    const delayMs = preferences.applicationContextDelayMinutes * 60_000;
    if (snapshot.capturedAtMs - this.activeContextStartedAtMs < delayMs || this.reportedContextKey === contextKey) {
      return null;
    }
    this.reportedContextKey = contextKey;
    return event("application-context", snapshot.capturedAtMs, 28, "application", snapshot.activeApplication, {
      application: snapshot.activeApplication,
      applicationType: snapshot.applicationType,
      windowTitle: titleKey || null,
      dwellMinutes: preferences.applicationContextDelayMinutes,
    });
  }
}

function isDesktopBuddy(application: string): boolean {
  return /(?:desktop[-_ ]?buddy|desktop-buddyos)/iu.test(application);
}

function event(
  type: CompanionEventType,
  occurredAtMs: number,
  priority: number,
  category: string,
  detail?: string,
  metadata?: Readonly<Record<string, string | number | boolean | null>>,
): CompanionContextEvent {
  return {
    id: `${type}-${occurredAtMs}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    occurredAtMs,
    priority,
    category,
    detail,
    metadata,
  };
}
