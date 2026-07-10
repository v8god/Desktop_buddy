import type {
  EdgeFallbackSource,
  VoiceConversationMode,
  VoiceGenderPreference,
  VoiceInputMode,
  VoiceMemoryMode,
  VoiceOutputSource,
  VoiceReplyLanguageMode,
  WhisperModelSize,
} from "../voice-manager/VoiceConversationTypes";

export type MemoryCaptureMode = VoiceMemoryMode;

export interface BuddyPreferences {
  readonly cursorTrackingEnabled: boolean;
  readonly keyboardReactionsEnabled: boolean;
  readonly typingTriggerKeyCount: number;
  readonly voiceEnabled: boolean;
  /** Legacy alias retained for older components. Mirrors voiceInputLanguage. */
  readonly voiceLanguage: string;
  readonly voiceInputMode: VoiceInputMode;
  readonly voiceInputLanguage: string;
  readonly voiceReplyLanguageMode: VoiceReplyLanguageMode;
  readonly voiceReplyLanguage: string;
  readonly voiceWhisperModel: WhisperModelSize;
  readonly voiceGenderPreference: VoiceGenderPreference;
  readonly voiceSource: VoiceOutputSource;
  readonly voiceURI: string | null;
  readonly piperVoiceId: string | null;
  readonly edgeVoiceId: string | null;
  readonly edgeVoiceByLanguage: Readonly<Record<string, string>>;
  readonly edgeVoiceConfigLanguage: string;
  readonly edgeFallbackSource: EdgeFallbackSource;
  readonly customVoiceProfileId: string | null;
  readonly voiceRate: number;
  readonly voicePitch: number;
  readonly voiceConversationMode: VoiceConversationMode;
  readonly voiceSilenceTimeoutMs: number;
  readonly voicePushToTalkEnabled: boolean;
  readonly casualStopCommandsEnabled: boolean;
  readonly voiceNoSpeechPromptEnabled: boolean;
  readonly voiceNoSpeechRetryLimit: number;
  readonly voiceNoSpeechTimeoutMs: number;
  readonly memoryMode: MemoryCaptureMode;
  readonly gttsTld: string;
  readonly radialMenuAutoCloseMs: number;
}

const STORAGE_KEY = "desktop-buddy-preferences-v6";

const DEFAULT_PREFERENCES: BuddyPreferences = {
  cursorTrackingEnabled: true,
  keyboardReactionsEnabled: true,
  typingTriggerKeyCount: 2,
  voiceEnabled: true,
  voiceLanguage: "en-IN",
  voiceInputMode: "browser",
  voiceInputLanguage: "en-IN",
  voiceReplyLanguageMode: "follow-input",
  voiceReplyLanguage: "en-IN",
  voiceWhisperModel: "base",
  voiceGenderPreference: "follow-character",
  voiceSource: "system",
  voiceURI: null,
  piperVoiceId: null,
  edgeVoiceId: "en-IN-NeerjaExpressiveNeural",
  edgeVoiceByLanguage: {
    "en-IN": "en-IN-NeerjaExpressiveNeural",
    "hi-IN": "hi-IN-SwaraNeural",
    "es-ES": "es-ES-ElviraNeural",
    "ru-RU": "ru-RU-SvetlanaNeural",
  },
  edgeVoiceConfigLanguage: "en-IN",
  edgeFallbackSource: "system",
  customVoiceProfileId: null,
  voiceRate: 1,
  voicePitch: 1,
  voiceConversationMode: "manual",
  voiceSilenceTimeoutMs: 1_800,
  voicePushToTalkEnabled: true,
  casualStopCommandsEnabled: true,
  voiceNoSpeechPromptEnabled: true,
  voiceNoSpeechRetryLimit: 3,
  voiceNoSpeechTimeoutMs: 7_000,
  memoryMode: "normal",
  gttsTld: "co.in",
  radialMenuAutoCloseMs: 10_000,
};

export function loadBuddyPreferences(): BuddyPreferences {
  if (typeof window === "undefined") return DEFAULT_PREFERENCES;
  const parsed = findExistingPreferences();
  return sanitizePreferences({ ...DEFAULT_PREFERENCES, ...parsed });
}

export function saveBuddyPreferences(preferences: BuddyPreferences): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizePreferences(preferences)));
  } catch {
    // Preferences are convenience state. A blocked localStorage must not stop
    // the desktop overlay from starting.
  }
}

function findExistingPreferences(): Partial<BuddyPreferences> {
  const direct = readKey(STORAGE_KEY);
  if (direct) return direct;

  const knownLegacyKeys = [
    "desktop-buddy-preferences-v5",
    "desktop-buddy-preferences-v4",
    "desktop-buddy-preferences-v3",
    "desktop-buddy-preferences-v2",
    "desktop-buddy-preferences",
    "desktopBuddyPreferences",
  ];
  for (const key of knownLegacyKeys) {
    const parsed = readKey(key);
    if (parsed) return parsed;
  }

  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (!key || !/buddy.*prefer|prefer.*buddy/iu.test(key)) continue;
      const parsed = readKey(key);
      if (parsed && ("voiceLanguage" in parsed || "cursorTrackingEnabled" in parsed)) return parsed;
    }
  } catch {
    return {};
  }
  return {};
}

function readKey(key: string): Partial<BuddyPreferences> | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? parsed as Partial<BuddyPreferences> : null;
  } catch {
    return null;
  }
}

function sanitizePreferences(value: Partial<BuddyPreferences>): BuddyPreferences {
  const sources: readonly VoiceOutputSource[] = ["system", "piper", "gtts", "edge", "voice-pack", "custom"];
  const genders: readonly VoiceGenderPreference[] = ["follow-character", "feminine", "masculine"];
  const inputModes: readonly VoiceInputMode[] = ["browser", "auto-multilingual"];
  const replyModes: readonly VoiceReplyLanguageMode[] = ["follow-input", "fixed", "mixed"];
  const fallbackSources: readonly EdgeFallbackSource[] = ["system", "gtts", "none"];
  const whisperModels: readonly WhisperModelSize[] = ["tiny", "base", "small"];
  const legacyLanguage = stringOr(value.voiceLanguage, DEFAULT_PREFERENCES.voiceLanguage);
  const inputLanguage = stringOr(value.voiceInputLanguage, legacyLanguage);
  const edgeVoiceByLanguage = stringRecordOr(value.edgeVoiceByLanguage, DEFAULT_PREFERENCES.edgeVoiceByLanguage);
  const legacyEdgeVoice = nullableString(value.edgeVoiceId) ?? DEFAULT_PREFERENCES.edgeVoiceId;
  if (legacyEdgeVoice && !edgeVoiceByLanguage[inputLanguage]) edgeVoiceByLanguage[inputLanguage] = legacyEdgeVoice;

  return {
    cursorTrackingEnabled: booleanOr(value.cursorTrackingEnabled, DEFAULT_PREFERENCES.cursorTrackingEnabled),
    keyboardReactionsEnabled: booleanOr(value.keyboardReactionsEnabled, DEFAULT_PREFERENCES.keyboardReactionsEnabled),
    typingTriggerKeyCount: numberIn(value.typingTriggerKeyCount, [2, 4, 6], DEFAULT_PREFERENCES.typingTriggerKeyCount),
    voiceEnabled: booleanOr(value.voiceEnabled, DEFAULT_PREFERENCES.voiceEnabled),
    voiceLanguage: inputLanguage,
    voiceInputMode: inputModes.includes(value.voiceInputMode as VoiceInputMode)
      ? value.voiceInputMode as VoiceInputMode
      : DEFAULT_PREFERENCES.voiceInputMode,
    voiceInputLanguage: inputLanguage,
    voiceReplyLanguageMode: replyModes.includes(value.voiceReplyLanguageMode as VoiceReplyLanguageMode)
      ? value.voiceReplyLanguageMode as VoiceReplyLanguageMode
      : DEFAULT_PREFERENCES.voiceReplyLanguageMode,
    voiceReplyLanguage: stringOr(value.voiceReplyLanguage, inputLanguage),
    voiceWhisperModel: whisperModels.includes(value.voiceWhisperModel as WhisperModelSize)
      ? value.voiceWhisperModel as WhisperModelSize
      : DEFAULT_PREFERENCES.voiceWhisperModel,
    voiceGenderPreference: genders.includes(value.voiceGenderPreference as VoiceGenderPreference)
      ? value.voiceGenderPreference as VoiceGenderPreference
      : DEFAULT_PREFERENCES.voiceGenderPreference,
    voiceSource: sources.includes(value.voiceSource as VoiceOutputSource)
      ? value.voiceSource as VoiceOutputSource
      : DEFAULT_PREFERENCES.voiceSource,
    voiceURI: nullableString(value.voiceURI),
    piperVoiceId: nullableString(value.piperVoiceId),
    edgeVoiceId: legacyEdgeVoice,
    edgeVoiceByLanguage,
    edgeVoiceConfigLanguage: stringOr(value.edgeVoiceConfigLanguage, inputLanguage),
    edgeFallbackSource: fallbackSources.includes(value.edgeFallbackSource as EdgeFallbackSource)
      ? value.edgeFallbackSource as EdgeFallbackSource
      : DEFAULT_PREFERENCES.edgeFallbackSource,
    customVoiceProfileId: nullableString(value.customVoiceProfileId),
    voiceRate: clampNumber(value.voiceRate, 0.6, 1.6, DEFAULT_PREFERENCES.voiceRate),
    voicePitch: clampNumber(value.voicePitch, 0.6, 1.5, DEFAULT_PREFERENCES.voicePitch),
    voiceConversationMode: value.voiceConversationMode === "continuous" ? "continuous" : "manual",
    voiceSilenceTimeoutMs: clampNumber(value.voiceSilenceTimeoutMs, 700, 10_000, DEFAULT_PREFERENCES.voiceSilenceTimeoutMs),
    voicePushToTalkEnabled: booleanOr(value.voicePushToTalkEnabled, DEFAULT_PREFERENCES.voicePushToTalkEnabled),
    casualStopCommandsEnabled: booleanOr(value.casualStopCommandsEnabled, DEFAULT_PREFERENCES.casualStopCommandsEnabled),
    voiceNoSpeechPromptEnabled: booleanOr(value.voiceNoSpeechPromptEnabled, DEFAULT_PREFERENCES.voiceNoSpeechPromptEnabled),
    voiceNoSpeechRetryLimit: clampInteger(value.voiceNoSpeechRetryLimit, 1, 10, DEFAULT_PREFERENCES.voiceNoSpeechRetryLimit),
    voiceNoSpeechTimeoutMs: clampNumber(value.voiceNoSpeechTimeoutMs, 3_000, 30_000, DEFAULT_PREFERENCES.voiceNoSpeechTimeoutMs),
    memoryMode: value.memoryMode === "private" ? "private" : "normal",
    gttsTld: stringOr(value.gttsTld, DEFAULT_PREFERENCES.gttsTld),
    radialMenuAutoCloseMs: clampNumber(value.radialMenuAutoCloseMs, 0, 120_000, DEFAULT_PREFERENCES.radialMenuAutoCloseMs),
  };
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value : fallback;
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function stringRecordOr(value: unknown, fallback: Readonly<Record<string, string>>): Record<string, string> {
  const record: Record<string, string> = { ...fallback };
  if (!value || typeof value !== "object" || Array.isArray(value)) return record;
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string" && item.trim() && key.trim()) record[key.trim()] = item.trim();
  }
  return record;
}

function clampNumber(value: unknown, minimum: number, maximum: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(minimum, Math.min(maximum, value))
    : fallback;
}

function numberIn(value: unknown, allowed: readonly number[], fallback: number): number {
  return typeof value === "number" && allowed.includes(value) ? value : fallback;
}

function clampInteger(value: unknown, minimum: number, maximum: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(Math.max(minimum, Math.min(maximum, value)))
    : fallback;
}
