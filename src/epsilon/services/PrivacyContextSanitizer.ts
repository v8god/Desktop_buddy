import type {
  CompanionContextEvent,
  CompanionPreferences,
  DesktopAwarenessSnapshot,
} from "../models/CompanionTypes";

export interface SanitizedCompanionContext {
  readonly application: string;
  readonly applicationType: string;
  readonly windowTitle: string | null;
  readonly memoryQuery: string;
  readonly providerContext: string;
}

const SECRETISH = /\b(?:api[_ -]?key|access[_ -]?token|password|passcode|secret|authorization|bearer)\b/iu;

export function sanitizeCompanionContext(
  event: CompanionContextEvent,
  awareness: DesktopAwarenessSnapshot,
  preferences: CompanionPreferences,
): SanitizedCompanionContext | null {
  if (!preferences.screenAwarenessEnabled || preferences.privacyMode === "paused") return null;
  const eventApplication = stringMetadata(event, "application");
  const application = clean(
    event.force ? eventApplication ?? awareness.activeApplication : awareness.activeApplication ?? eventApplication,
    80,
  );
  if (!application) return null;
  const eventApplicationType = stringMetadata(event, "applicationType");
  const rawApplicationType = event.force
    ? eventApplicationType ?? awareness.applicationType
    : awareness.applicationType === "unknown" ? eventApplicationType : awareness.applicationType;
  const applicationType = clean(rawApplicationType, 32) ?? "other";
  const mayUseTitle = preferences.observeWindowTitles
    && preferences.privacyMode === "window-titles";
  const eventWindowTitle = stringMetadata(event, "windowTitle");
  const localTitle = mayUseTitle
    ? redactTitle(event.force ? eventWindowTitle ?? awareness.activeWindowTitle : awareness.activeWindowTitle ?? eventWindowTitle)
    : null;
  const providerTitle = preferences.shareWindowTitlesWithAI ? localTitle : null;
  const memoryQuery = [applicationType, application, localTitle].filter(Boolean).join(" ").slice(0, 220);
  const providerContext = [
    `Application: ${application}`,
    `Application category: ${applicationType}`,
    providerTitle ? `Permitted window title: ${providerTitle}` : "Window title: not shared",
  ].join("\n");
  return { application, applicationType, windowTitle: localTitle, memoryQuery, providerContext };
}

export function redactTitle(value: string | null | undefined): string | null {
  const normalized = clean(value, 140);
  if (!normalized || SECRETISH.test(normalized)) return null;
  return normalized
    .replace(/[A-Z]:\\[^\s|]+/giu, "[local path]")
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b/giu, "[email]")
    .replace(/https?:\/\/([^\s/?#]+)[^\s]*/giu, "$1")
    .replace(/\b\d{12,19}\b/gu, "[number]")
    .slice(0, 120);
}

function stringMetadata(event: CompanionContextEvent, key: string): string | null {
  const value = event.metadata?.[key];
  return typeof value === "string" ? value : null;
}

function clean(value: string | null | undefined, maximum: number): string | null {
  const normalized = value?.replace(/\s+/gu, " ").trim();
  return normalized ? normalized.slice(0, maximum) : null;
}
