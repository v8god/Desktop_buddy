import type { VoiceGenderHint } from "../../services/voice-manager/VoiceConversationTypes";

export type CompanionFrequency = "quiet" | "balanced" | "chatty";
export type CompanionRelationshipStyle = "supportive" | "playful" | "direct" | "calm";
export type CompanionPrivacyMode = "app-only" | "window-titles" | "paused";
export type CompanionRoleCatalogMode = "follow-character" | "feminine" | "masculine";
export type CompanionRolePreset =
  | "standard"
  | "girlfriend"
  | "sister"
  | "secretary"
  | "attendant"
  | "friend"
  | "mentor"
  | "boyfriend"
  | "brother"
  | "butler";
export type CompanionScreenUnderstandingMode = "off" | "on-demand" | "sampled" | "active";
export type CompanionSpontaneousStyle = "mixed" | "fun" | "facts" | "caring" | "role-driven";
export type CompanionScreenAIStatus = "disabled" | "unavailable" | "limit-reached" | "completed" | "failed";
export type CompanionScreenAIInput = "none" | "text" | "vision";

export type ApplicationType =
  | "code"
  | "browser"
  | "design"
  | "terminal"
  | "office"
  | "files"
  | "communication"
  | "media"
  | "game"
  | "system"
  | "other"
  | "unknown";

export type CompanionEventType =
  | "battery-low"
  | "laptop-unplugged"
  | "wifi-disconnected"
  | "long-idle"
  | "typing-long"
  | "midnight"
  | "lunch-time"
  | "compile-finished"
  | "download-completed"
  | "notification-received"
  | "ambient-animation"
  | "application-context"
  | "screen-context"
  | "spontaneous-comment";

export type CompanionEmotion =
  | "neutral"
  | "happy"
  | "caring"
  | "playful"
  | "concerned"
  | "tired"
  | "proud"
  | "sad"
  | "annoyed"
  | "sarcastic"
  | "affectionate";

export type CompanionDelivery = "comment" | "silent";

export type CompanionAnimationState =
  | "idle_neutral"
  | "soft_smile"
  | "happy"
  | "closed_eye_smile"
  | "curious"
  | "surprised"
  | "notification"
  | "typing"
  | "celebrate"
  | "ai_completed"
  | "low_battery"
  | "sleepy"
  | "sleep";

export interface CompanionPreferences {
  readonly enabled: boolean;
  readonly conversationFrequency: CompanionFrequency;
  readonly idleTimerMinutes: number;
  readonly maxCommentsPerHour: number;
  readonly relationshipStyle: CompanionRelationshipStyle;
  readonly roleCatalogMode: CompanionRoleCatalogMode;
  readonly rolePreset: CompanionRolePreset;
  readonly sarcasmLevel: number;
  readonly teasingLevel: number;
  readonly caringLevel: number;
  readonly angerLevel: number;
  readonly randomAnimationFrequencyMinutes: number;
  readonly spontaneousCommentsEnabled: boolean;
  readonly spontaneousAIEnabled: boolean;
  readonly spontaneousIntervalMinutes: number;
  readonly spontaneousStyle: CompanionSpontaneousStyle;
  readonly screenAwarenessEnabled: boolean;
  readonly privacyMode: CompanionPrivacyMode;
  readonly observeApplication: boolean;
  readonly observeWindowTitles: boolean;
  readonly observeBattery: boolean;
  readonly observeConnectivity: boolean;
  readonly observeActivity: boolean;
  readonly observeNotifications: boolean;
  readonly applicationContextReactionsEnabled: boolean;
  readonly applicationContextDelayMinutes: number;
  readonly aiContextEnabled: boolean;
  readonly aiContextMaxPerHour: number;
  readonly relationshipMemoryEnabled: boolean;
  readonly shareWindowTitlesWithAI: boolean;
  readonly screenUnderstandingMode: CompanionScreenUnderstandingMode;
  readonly screenSampleIntervalSeconds: number;
  readonly readAccessibleWindowText: boolean;
  readonly screenAIAnalysisEnabled: boolean;
  readonly shareActiveWindowImageWithAI: boolean;
  readonly screenAIAnalysisMaxPerHour: number;
  readonly blockSensitiveScreens: boolean;
  readonly blockedApplications: readonly string[];
  readonly silentHoursEnabled: boolean;
  readonly silentHoursStart: string;
  readonly silentHoursEnd: string;
  readonly sleepMode: boolean;
}

export interface NativeDesktopSnapshot {
  readonly activeApplication: string | null;
  readonly activeWindowTitle: string | null;
  readonly batteryPercent: number | null;
  readonly charging: boolean | null;
  readonly wifiConnected: boolean | null;
  readonly wifiName: string | null;
  readonly capturedAtMs: number;
}

export interface NativeActiveWindowContext {
  readonly activeApplication: string | null;
  readonly activeWindowTitle: string | null;
  readonly accessibleText: string | null;
  readonly imagePngBase64: string | null;
  readonly imageWidth: number | null;
  readonly imageHeight: number | null;
  readonly capturedAtMs: number;
  readonly nativeError: string | null;
}

export interface DesktopAwarenessSnapshot {
  readonly capturedAtMs: number;
  readonly activeApplication: string | null;
  readonly activeWindowTitle: string | null;
  readonly applicationType: ApplicationType;
  readonly idleMs: number;
  readonly keyboardActive: boolean;
  readonly mouseActive: boolean;
  readonly batteryPercent: number | null;
  readonly charging: boolean | null;
  readonly wifiConnected: boolean | null;
  readonly wifiName: string | null;
  readonly online: boolean;
  readonly localHour: number;
  readonly localMinute: number;
  readonly nativeAvailable: boolean;
  readonly lastNativeError: string | null;
}

export interface ActiveWindowUnderstandingSnapshot {
  readonly status: "idle" | "reading" | "ready" | "blocked" | "error";
  readonly capturedAtMs: number | null;
  readonly activeApplication: string | null;
  readonly activeWindowTitle: string | null;
  readonly localSummary: string | null;
  readonly aiSummary: string | null;
  readonly accessibleCharacterCount: number;
  readonly imageSharedWithAI: boolean;
  readonly aiStatus: CompanionScreenAIStatus;
  readonly aiInput: CompanionScreenAIInput;
  readonly blockedReason: string | null;
  readonly lastError: string | null;
}

export interface CompanionContextEvent {
  readonly id: string;
  readonly type: CompanionEventType;
  readonly occurredAtMs: number;
  readonly priority: number;
  readonly category: string;
  readonly detail?: string;
  readonly metadata?: Readonly<Record<string, string | number | boolean | null>>;
  readonly force?: boolean;
}

export interface CompanionReaction {
  readonly id: string;
  readonly eventId: string;
  readonly eventType: CompanionEventType;
  readonly createdAtMs: number;
  readonly delivery: CompanionDelivery;
  readonly text: string | null;
  readonly emotion: CompanionEmotion;
  readonly stateId: CompanionAnimationState;
  readonly expression: string;
  readonly voiceStyle: string;
  readonly eyeMovement: string;
  readonly headMovement: string;
  readonly source: "local" | "ai" | "memory";
}

export interface CompanionEngineSnapshot {
  readonly started: boolean;
  readonly preferences: CompanionPreferences;
  readonly awareness: DesktopAwarenessSnapshot;
  readonly characterGender: VoiceGenderHint;
  readonly effectiveRole: CompanionRolePreset;
  readonly screenUnderstanding: ActiveWindowUnderstandingSnapshot;
  readonly lastReaction: CompanionReaction | null;
  readonly lastSuppressedReason: string | null;
  readonly commentsThisHour: number;
  readonly aiCommentsThisHour: number;
  readonly screenAnalysesThisHour: number;
  readonly pendingEventCount: number;
  readonly intelligenceBusy: boolean;
  readonly lastIntelligenceError: string | null;
}
