import { invoke } from "@tauri-apps/api/core";

import type { VoiceGenderHint } from "../../services/voice-manager/VoiceConversationTypes";
import {
  adaptLocalTextForRole,
  resolveCompanionRole,
} from "../config/CompanionRoleCatalog";
import type {
  ActiveWindowUnderstandingSnapshot,
  CompanionContextEvent,
  CompanionPreferences,
  CompanionReaction,
  CompanionScreenAIInput,
  CompanionScreenAIStatus,
  DesktopAwarenessSnapshot,
  NativeActiveWindowContext,
} from "../models/CompanionTypes";
import type { ScreenContextAnalyzer } from "./ScreenContextAnalyzer";

const ACCESSIBLE_TEXT_LIMIT = 6_000;
const PROVIDER_TEXT_LIMIT = 4_000;
const SCREEN_AI_WINDOW_MS = 60 * 60_000;

export interface ActiveWindowUnderstandingResult {
  readonly snapshot: ActiveWindowUnderstandingSnapshot;
  readonly event: CompanionContextEvent | null;
  readonly reaction: CompanionReaction | null;
}

interface ScreenAIPlan {
  readonly mayAnalyze: boolean;
  readonly includeImage: boolean;
  readonly status: CompanionScreenAIStatus;
  readonly input: CompanionScreenAIInput;
  readonly warning: string | null;
}

export function emptyActiveWindowUnderstandingSnapshot(): ActiveWindowUnderstandingSnapshot {
  return {
    status: "idle",
    capturedAtMs: null,
    activeApplication: null,
    activeWindowTitle: null,
    localSummary: null,
    aiSummary: null,
    accessibleCharacterCount: 0,
    imageSharedWithAI: false,
    aiStatus: "disabled",
    aiInput: "none",
    blockedReason: null,
    lastError: null,
  };
}

export class ActiveWindowUnderstandingService {
  private lastAutomaticCaptureAtMs = 0;
  private aiAnalysisTimes: number[] = [];

  constructor(private readonly analyzer: ScreenContextAnalyzer) {}

  analysesThisHour(now = Date.now()): number {
    this.aiAnalysisTimes = this.aiAnalysisTimes.filter(value => now - value < SCREEN_AI_WINDOW_MS);
    return this.aiAnalysisTimes.length;
  }

  shouldCaptureAutomatically(now: number, preferences: CompanionPreferences): boolean {
    if (!preferences.enabled
      || !preferences.screenAwarenessEnabled
      || preferences.privacyMode === "paused"
      || preferences.sleepMode
      || (preferences.screenUnderstandingMode !== "sampled" && preferences.screenUnderstandingMode !== "active")) {
      return false;
    }
    const configured = Math.max(15, preferences.screenSampleIntervalSeconds) * 1_000;
    const interval = preferences.screenUnderstandingMode === "active"
      ? Math.max(15_000, Math.round(configured / 3))
      : configured;
    return now - this.lastAutomaticCaptureAtMs >= interval;
  }

  clear(): ActiveWindowUnderstandingSnapshot {
    return emptyActiveWindowUnderstandingSnapshot();
  }

  async capture(
    awareness: DesktopAwarenessSnapshot,
    preferences: CompanionPreferences,
    characterGender: VoiceGenderHint,
    manual: boolean,
  ): Promise<ActiveWindowUnderstandingResult> {
    const now = Date.now();
    if (!manual) this.lastAutomaticCaptureAtMs = now;
    const blocked = preflightBlockReason(awareness, preferences, manual);
    if (blocked) return blockedResult(blocked, awareness);

    try {
      const aiPlan = this.planAI(now, preferences);
      const native = await invoke<NativeActiveWindowContext>("epsilon_read_active_window_context", {
        includeImage: aiPlan.includeImage,
        includeAccessibilityText: preferences.readAccessibleWindowText,
        expectedApplication: awareness.activeApplication,
      });
      if (native.nativeError) {
        return errorResult(native.nativeError, native);
      }
      const application = clean(native.activeApplication, 120) ?? awareness.activeApplication;
      const titleForFiltering = clean(native.activeWindowTitle, 180);
      const returnedBlock = returnedContextBlockReason(application, titleForFiltering, preferences);
      if (returnedBlock) return blockedNativeResult(returnedBlock, native);

      const accessibleText = preferences.readAccessibleWindowText
        ? sanitizeAccessibleText(native.accessibleText)
        : null;
      const textBlock = preferences.blockSensitiveScreens ? sensitiveTextReason(accessibleText) : null;
      if (textBlock) return blockedNativeResult(textBlock, native);

      const localTitle = preferences.privacyMode === "window-titles" && preferences.observeWindowTitles
        ? titleForFiltering
        : null;
      const localSummary = buildLocalSummary(
        application ?? "Unknown application",
        awareness.applicationType,
        localTitle,
        accessibleText,
      );
      let aiSummary: string | null = null;
      let aiComment: string | null = null;
      let aiError: string | null = aiPlan.warning;
      let aiStatus = aiPlan.status;
      let reaction: CompanionReaction | null = null;
      let imageSharedWithAI = false;

      if (aiPlan.mayAnalyze) {
        try {
          const analysis = await this.analyzer.analyze({
            application: application ?? "Unknown application",
            applicationType: awareness.applicationType,
            windowTitle: preferences.shareWindowTitlesWithAI ? localTitle : null,
            accessibleText: accessibleText?.slice(0, PROVIDER_TEXT_LIMIT) ?? null,
            localSummary,
            imagePngBase64: aiPlan.includeImage ? native.imagePngBase64 : null,
          }, preferences, characterGender);
          if (analysis) {
            this.recordAIAnalysis(now);
            aiStatus = "completed";
            aiSummary = analysis.summary;
            aiComment = analysis.comment;
            imageSharedWithAI = aiPlan.includeImage && Boolean(native.imagePngBase64);
            if (aiComment) {
              reaction = makeReaction(
                aiComment,
                analysis.emotion,
                analysis.stateId,
                preferences,
                characterGender,
                now,
                "ai",
              );
            }
          } else {
            aiStatus = "failed";
            aiError = "The configured AI route returned no screen analysis.";
          }
        } catch (caught) {
          aiStatus = "failed";
          aiError = caught instanceof Error ? caught.message : String(caught);
        }
      }

      if (!reaction) {
        const localComment = localContextComment(localSummary, manual);
        if (localComment) {
          reaction = makeReaction(
            adaptLocalTextForRole(localComment, preferences, characterGender),
            /error|failed|warning|problem/iu.test(localSummary) ? "concerned" : "neutral",
            /error|failed|warning|problem/iu.test(localSummary) ? "curious" : "soft_smile",
            preferences,
            characterGender,
            now,
            "local",
          );
        }
      }

      const event = reaction ? makeEvent(application, localSummary, manual, now) : null;
      return {
        snapshot: {
          status: "ready",
          capturedAtMs: native.capturedAtMs,
          activeApplication: application,
          activeWindowTitle: localTitle,
          localSummary,
          aiSummary,
          accessibleCharacterCount: accessibleText?.length ?? 0,
          imageSharedWithAI,
          aiStatus,
          aiInput: aiPlan.input,
          blockedReason: null,
          lastError: aiError,
        },
        event,
        reaction: event && reaction ? { ...reaction, eventId: event.id } : null,
      };
    } catch (caught) {
      return {
        snapshot: {
          ...emptyActiveWindowUnderstandingSnapshot(),
          status: "error",
          capturedAtMs: now,
          activeApplication: awareness.activeApplication,
          activeWindowTitle: null,
          aiStatus: "failed",
          lastError: caught instanceof Error ? caught.message : String(caught),
        },
        event: null,
        reaction: null,
      };
    }
  }

  private planAI(now: number, preferences: CompanionPreferences): ScreenAIPlan {
    if (!preferences.screenAIAnalysisEnabled) {
      return { mayAnalyze: false, includeImage: false, status: "disabled", input: "none", warning: null };
    }
    if (preferences.screenAIAnalysisMaxPerHour <= 0
      || this.analysesThisHour(now) >= preferences.screenAIAnalysisMaxPerHour) {
      return {
        mayAnalyze: false,
        includeImage: false,
        status: "limit-reached",
        input: "none",
        warning: "The hourly screen-AI analysis limit was reached or set to zero.",
      };
    }
    if (preferences.shareActiveWindowImageWithAI && this.analyzer.available(true)) {
      return { mayAnalyze: true, includeImage: true, status: "unavailable", input: "vision", warning: null };
    }
    if (this.analyzer.available(false)) {
      return {
        mayAnalyze: true,
        includeImage: false,
        status: "unavailable",
        input: "text",
        warning: preferences.shareActiveWindowImageWithAI
          ? "No configured vision route was available, so screen analysis used privacy-filtered text only."
          : null,
      };
    }
    return {
      mayAnalyze: false,
      includeImage: false,
      status: "unavailable",
      input: "none",
      warning: preferences.shareActiveWindowImageWithAI
        ? "No enabled AI provider with text and vision capability is configured."
        : "No enabled text-capable AI provider route is configured.",
    };
  }

  private recordAIAnalysis(now: number): void {
    this.aiAnalysisTimes = this.aiAnalysisTimes.filter(value => now - value < SCREEN_AI_WINDOW_MS);
    this.aiAnalysisTimes.push(now);
  }
}

function preflightBlockReason(
  awareness: DesktopAwarenessSnapshot,
  preferences: CompanionPreferences,
  manual: boolean,
): string | null {
  if (!preferences.enabled && !manual) return "Companion Mode is disabled.";
  if (!preferences.screenAwarenessEnabled || preferences.privacyMode === "paused") return "Screen awareness is paused.";
  if (preferences.screenUnderstandingMode === "off") return "Active-window understanding is off.";
  if (!manual && preferences.screenUnderstandingMode === "on-demand") return "Active-window understanding is on-demand only.";
  if (preferences.sleepMode) return "Sleep mode is active.";
  if (!awareness.activeApplication) return "No active application is available.";
  return returnedContextBlockReason(awareness.activeApplication, awareness.activeWindowTitle, preferences);
}

function returnedContextBlockReason(
  application: string | null,
  title: string | null,
  preferences: CompanionPreferences,
): string | null {
  const searchable = `${application ?? ""} ${title ?? ""}`.toLocaleLowerCase();
  if (/(?:desktop[-_ ]?buddy|desktop-buddyos)/u.test(searchable)) return "Desktop Buddy does not inspect its own window.";
  if (preferences.blockedApplications.some(blocked => blocked && searchable.includes(blocked.toLocaleLowerCase()))) {
    return "The active application is on the blocked-app list.";
  }
  if (preferences.blockSensitiveScreens && /\b(?:password|passcode|sign[ -]?in|log[ -]?in|bank|banking|payment|checkout|credit card|debit card|wallet|authenticator|one[- ]?time password|otp|two[- ]?factor|2fa|private browsing|incognito)\b/iu.test(searchable)) {
    return "A sensitive login, payment, identity, or private-browsing context was detected.";
  }
  return null;
}

function sensitiveTextReason(value: string | null): string | null {
  if (!value) return null;
  if (/\b(?:enter|type|confirm|verify)\b.{0,30}\b(?:password|passcode|pin|otp|one[- ]?time password|card number|cvv|security code)\b/iu.test(value)) {
    return "Sensitive credential or payment fields were detected in the accessible window text.";
  }
  return null;
}

function sanitizeAccessibleText(value: string | null): string | null {
  if (!value) return null;
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const raw of value.split(/\r?\n/gu)) {
    const line = raw
      .replace(/\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b/giu, "[email]")
      .replace(/https?:\/\/([^\s/?#]+)[^\s]*/giu, "$1")
      .replace(/[A-Z]:\\[^\s|]+/giu, "[local path]")
      .replace(/\b\d{12,19}\b/gu, "[number]")
      .replace(/\s+/gu, " ")
      .trim();
    if (!line || /\b(?:password|passcode|secret|api[_ -]?key|access[_ -]?token|authorization|bearer)\b/iu.test(line)) continue;
    for (let offset = 0; offset < line.length; offset += 320) {
      const chunk = line.slice(offset, offset + 320).trim();
      if (!chunk) continue;
      const key = chunk.toLocaleLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push(chunk);
      if (lines.join("\n").length >= ACCESSIBLE_TEXT_LIMIT) break;
    }
    if (lines.join("\n").length >= ACCESSIBLE_TEXT_LIMIT) break;
  }
  const joined = lines.join("\n").slice(0, ACCESSIBLE_TEXT_LIMIT).trim();
  return joined || null;
}

function buildLocalSummary(
  application: string,
  applicationType: string,
  title: string | null,
  text: string | null,
): string {
  const searchable = `${title ?? ""}\n${text ?? ""}`;
  const location = title ? `${application} (${title})` : application;
  if (/\b(?:error|failed|failure|exception|traceback|cannot|could not|warning)\b/iu.test(searchable)) {
    return `An error, warning, or failed operation is visible in ${location}.`;
  }
  if (/\b(?:build succeeded|build finished|compiled successfully|tests? passed|validation passed|completed successfully)\b/iu.test(searchable)) {
    return `A build, test, or validation appears to have completed successfully in ${location}.`;
  }
  if (applicationType === "code") return `Code or project work is visible in ${location}.`;
  if (applicationType === "terminal") return `Terminal output or a command session is visible in ${location}.`;
  if (applicationType === "design") return `A design or image-editing workspace is visible in ${location}.`;
  if (applicationType === "office") return `A document or office workspace is visible in ${location}.`;
  if (applicationType === "media") return `Media content is visible in ${location}.`;
  if (applicationType === "browser") return `A browser page is visible in ${location}.`;
  return `The active ${applicationType || "application"} window is ${location}.`;
}

function localContextComment(summary: string, manual: boolean): string | null {
  if (/error|failed|warning|problem/iu.test(summary)) return "There seems to be an error or warning visible. I can help inspect it when you ask.";
  if (/completed successfully|passed/iu.test(summary)) return "That looks like a successful result.";
  return manual ? "I read the active window context and updated the local summary." : null;
}

function makeEvent(
  application: string | null,
  summary: string,
  manual: boolean,
  now: number,
): CompanionContextEvent {
  return {
    id: `screen-context-${now}-${Math.random().toString(36).slice(2, 8)}`,
    type: "screen-context",
    occurredAtMs: now,
    priority: manual ? 90 : 24,
    category: "screen-context",
    detail: summary,
    metadata: { application, manual },
    force: manual,
  };
}

function makeReaction(
  text: string,
  emotion: CompanionReaction["emotion"],
  stateId: CompanionReaction["stateId"],
  preferences: CompanionPreferences,
  characterGender: VoiceGenderHint,
  now: number,
  source: CompanionReaction["source"],
): CompanionReaction {
  const role = resolveCompanionRole(preferences, characterGender);
  return {
    id: `reaction-screen-${now}-${Math.random().toString(36).slice(2, 8)}`,
    eventId: "pending-screen-context",
    eventType: "screen-context",
    createdAtMs: now,
    delivery: "comment",
    text,
    emotion,
    stateId,
    expression: emotion === "concerned" ? "concerned" : emotion === "playful" ? "smirk" : "attentive",
    voiceStyle: role === "secretary" || role === "butler" ? "clear-formal" : emotion === "caring" ? "warm" : "conversational",
    eyeMovement: "look-forward",
    headMovement: emotion === "concerned" ? "small-tilt" : "small-nod",
    source,
  };
}

function blockedResult(reason: string, awareness: DesktopAwarenessSnapshot): ActiveWindowUnderstandingResult {
  return {
    snapshot: {
      ...emptyActiveWindowUnderstandingSnapshot(),
      status: "blocked",
      capturedAtMs: Date.now(),
      activeApplication: awareness.activeApplication,
      blockedReason: reason,
    },
    event: null,
    reaction: null,
  };
}

function blockedNativeResult(reason: string, native: NativeActiveWindowContext): ActiveWindowUnderstandingResult {
  return {
    snapshot: {
      ...emptyActiveWindowUnderstandingSnapshot(),
      status: "blocked",
      capturedAtMs: native.capturedAtMs,
      activeApplication: native.activeApplication,
      blockedReason: reason,
    },
    event: null,
    reaction: null,
  };
}

function errorResult(message: string, native: NativeActiveWindowContext): ActiveWindowUnderstandingResult {
  return {
    snapshot: {
      ...emptyActiveWindowUnderstandingSnapshot(),
      status: "error",
      capturedAtMs: native.capturedAtMs,
      activeApplication: native.activeApplication,
      lastError: message,
    },
    event: null,
    reaction: null,
  };
}

function clean(value: string | null, maximum: number): string | null {
  const normalized = value?.replace(/\s+/gu, " ").trim();
  return normalized ? normalized.slice(0, maximum) : null;
}
