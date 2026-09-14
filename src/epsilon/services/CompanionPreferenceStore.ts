import { DEFAULT_COMPANION_PREFERENCES } from "../config/CompanionDefaults";
import type {
  CompanionFrequency,
  CompanionPreferences,
  CompanionPrivacyMode,
  CompanionRelationshipStyle,
  CompanionRoleCatalogMode,
  CompanionRolePreset,
  CompanionScreenUnderstandingMode,
  CompanionSpontaneousStyle,
} from "../models/CompanionTypes";

const STORAGE_KEY = "desktop-buddy.phase-epsilon.companion-preferences.v1";

export function loadCompanionPreferences(): CompanionPreferences {
  if (typeof localStorage === "undefined") return DEFAULT_COMPANION_PREFERENCES;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_COMPANION_PREFERENCES;
    return sanitize(JSON.parse(raw) as Partial<CompanionPreferences>);
  } catch {
    return DEFAULT_COMPANION_PREFERENCES;
  }
}

export function saveCompanionPreferences(preferences: CompanionPreferences): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitize(preferences)));
}

function sanitize(value: Partial<CompanionPreferences>): CompanionPreferences {
  const defaults = DEFAULT_COMPANION_PREFERENCES;
  return {
    enabled: boolean(value.enabled, defaults.enabled),
    conversationFrequency: oneOf(value.conversationFrequency, ["quiet", "balanced", "chatty"] as const, defaults.conversationFrequency),
    idleTimerMinutes: integer(value.idleTimerMinutes, 2, 180, defaults.idleTimerMinutes),
    maxCommentsPerHour: integer(value.maxCommentsPerHour, 0, 20, defaults.maxCommentsPerHour),
    relationshipStyle: oneOf(value.relationshipStyle, ["supportive", "playful", "direct", "calm"] as const, defaults.relationshipStyle),
    roleCatalogMode: oneOf(value.roleCatalogMode, ["follow-character", "feminine", "masculine"] as const, defaults.roleCatalogMode),
    rolePreset: oneOf(value.rolePreset, ["standard", "girlfriend", "sister", "secretary", "attendant", "friend", "mentor", "boyfriend", "brother", "butler"] as const, defaults.rolePreset),
    sarcasmLevel: integer(value.sarcasmLevel, 0, 100, defaults.sarcasmLevel),
    teasingLevel: integer(value.teasingLevel, 0, 100, defaults.teasingLevel),
    caringLevel: integer(value.caringLevel, 0, 100, defaults.caringLevel),
    angerLevel: integer(value.angerLevel, 0, 100, defaults.angerLevel),
    randomAnimationFrequencyMinutes: integer(value.randomAnimationFrequencyMinutes, 0, 120, defaults.randomAnimationFrequencyMinutes),
    spontaneousCommentsEnabled: boolean(value.spontaneousCommentsEnabled, defaults.spontaneousCommentsEnabled),
    spontaneousAIEnabled: boolean(value.spontaneousAIEnabled, defaults.spontaneousAIEnabled),
    spontaneousIntervalMinutes: integer(value.spontaneousIntervalMinutes, 1, 120, defaults.spontaneousIntervalMinutes),
    spontaneousStyle: oneOf(value.spontaneousStyle, ["mixed", "fun", "facts", "caring", "role-driven"] as const, defaults.spontaneousStyle),
    screenAwarenessEnabled: boolean(value.screenAwarenessEnabled, defaults.screenAwarenessEnabled),
    privacyMode: oneOf(value.privacyMode, ["app-only", "window-titles", "paused"] as const, defaults.privacyMode),
    observeApplication: boolean(value.observeApplication, defaults.observeApplication),
    observeWindowTitles: boolean(value.observeWindowTitles, defaults.observeWindowTitles),
    observeBattery: boolean(value.observeBattery, defaults.observeBattery),
    observeConnectivity: boolean(value.observeConnectivity, defaults.observeConnectivity),
    observeActivity: boolean(value.observeActivity, defaults.observeActivity),
    observeNotifications: boolean(value.observeNotifications, defaults.observeNotifications),
    applicationContextReactionsEnabled: boolean(value.applicationContextReactionsEnabled, defaults.applicationContextReactionsEnabled),
    applicationContextDelayMinutes: integer(value.applicationContextDelayMinutes, 1, 120, defaults.applicationContextDelayMinutes),
    aiContextEnabled: boolean(value.aiContextEnabled, defaults.aiContextEnabled),
    aiContextMaxPerHour: integer(value.aiContextMaxPerHour, 0, 10, defaults.aiContextMaxPerHour),
    relationshipMemoryEnabled: boolean(value.relationshipMemoryEnabled, defaults.relationshipMemoryEnabled),
    shareWindowTitlesWithAI: boolean(value.shareWindowTitlesWithAI, defaults.shareWindowTitlesWithAI),
    screenUnderstandingMode: oneOf(value.screenUnderstandingMode, ["off", "on-demand", "sampled", "active"] as const, defaults.screenUnderstandingMode),
    screenSampleIntervalSeconds: integer(value.screenSampleIntervalSeconds, 15, 900, defaults.screenSampleIntervalSeconds),
    readAccessibleWindowText: boolean(value.readAccessibleWindowText, defaults.readAccessibleWindowText),
    screenAIAnalysisEnabled: boolean(value.screenAIAnalysisEnabled, defaults.screenAIAnalysisEnabled),
    shareActiveWindowImageWithAI: boolean(value.shareActiveWindowImageWithAI, defaults.shareActiveWindowImageWithAI),
    screenAIAnalysisMaxPerHour: integer(value.screenAIAnalysisMaxPerHour, 0, 10, defaults.screenAIAnalysisMaxPerHour),
    blockSensitiveScreens: boolean(value.blockSensitiveScreens, defaults.blockSensitiveScreens),
    blockedApplications: stringList(value.blockedApplications, defaults.blockedApplications),
    silentHoursEnabled: boolean(value.silentHoursEnabled, defaults.silentHoursEnabled),
    silentHoursStart: time(value.silentHoursStart, defaults.silentHoursStart),
    silentHoursEnd: time(value.silentHoursEnd, defaults.silentHoursEnd),
    sleepMode: boolean(value.sleepMode, defaults.sleepMode),
  };
}

function boolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function integer(value: unknown, minimum: number, maximum: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(minimum, Math.min(maximum, Math.round(value)));
}

function oneOf<T extends string>(value: unknown, choices: readonly T[], fallback: T): T {
  return typeof value === "string" && choices.includes(value as T) ? value as T : fallback;
}

function stringList(value: unknown, fallback: readonly string[]): readonly string[] {
  if (!Array.isArray(value)) return fallback;
  const cleaned = value
    .filter((entry): entry is string => typeof entry === "string")
    .map(entry => entry.trim().toLocaleLowerCase())
    .filter(Boolean)
    .slice(0, 40);
  return cleaned.length > 0 ? [...new Set(cleaned)] : fallback;
}

function time(value: unknown, fallback: string): string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/u.test(value) ? value : fallback;
}

export type { CompanionFrequency, CompanionPrivacyMode, CompanionRelationshipStyle, CompanionRoleCatalogMode, CompanionRolePreset, CompanionScreenUnderstandingMode, CompanionSpontaneousStyle };
