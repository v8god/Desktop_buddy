export type VoiceConversationPhase =
  | "idle"
  | "requesting-permission"
  | "listening"
  | "thinking"
  | "speaking"
  | "error";

export type VoiceConversationMode = "manual" | "continuous";
export type VoicePlaybackState = "idle" | "playing" | "paused";
export type VoiceMemoryMode = "normal" | "private";
export type VoiceOutputSource = "system" | "piper" | "gtts" | "edge" | "voice-pack" | "custom";
export type VoiceGenderHint = "feminine" | "masculine";
export type VoiceGenderPreference = "follow-character" | VoiceGenderHint;
export type VoiceInputMode = "browser" | "auto-multilingual";
export type VoiceReplyLanguageMode = "follow-input" | "fixed" | "mixed";
export type EdgeFallbackSource = "system" | "gtts" | "none";
export type WhisperModelSize = "tiny" | "base" | "small";
export type SpeechRecognitionEngine = "browser" | "local-whisper" | "typed";
export type VoiceResponseEmotion =
  | "neutral"
  | "happy"
  | "loving"
  | "curious"
  | "confused"
  | "sad"
  | "sleepy"
  | "surprised"
  | "focused"
  | "proud"
  | "annoyed"
  | "angry"
  | "scared"
  | "embarrassed"
  | "disgusted"
  | "sarcastic"
  | "condescending";


export type CharacterReactionMood =
  | "neutral"
  | "happy"
  | "amused"
  | "loving"
  | "curious"
  | "confused"
  | "annoyed"
  | "angry"
  | "disgusted"
  | "sarcastic"
  | "condescending"
  | "sad"
  | "scared"
  | "surprised"
  | "embarrassed"
  | "proud"
  | "sleepy"
  | "focused";

export interface CharacterReactionDirective {
  readonly mood: CharacterReactionMood;
  readonly intensity: number;
  readonly expressionId: string | null;
  readonly motionStateId: string | null;
}

export type AIMemoryType =
  | "fact"
  | "collection-item"
  | "entity-relation"
  | "decision"
  | "correction"
  | "qa"
  | "temporary";

export interface MemoryProposal {
  readonly content: string;
  readonly category: string;
  readonly importance: number;
  readonly confidence: number;
  readonly rationale: string;
  readonly memoryType?: AIMemoryType;
  readonly subjectType?: "user" | "person" | "project" | "topic";
  readonly subjectLabel?: string;
  readonly predicate?: string;
  readonly object?: string;
  readonly collectionKey?: string;
  readonly collectionLabel?: string;
  readonly aliases?: readonly string[];
  readonly supersedes?: string | null;
}

export interface TaskIntentProposal {
  readonly title: string;
  readonly description: string;
  readonly requiresApproval: boolean;
  readonly suggestedAgent: string | null;
}

export type CustomVoiceProcessingState =
  | "reference-ready"
  | "processing"
  | "ready"
  | "error";

export interface VoiceDescriptor {
  readonly voiceURI: string;
  readonly name: string;
  readonly lang: string;
  readonly localService: boolean;
  readonly default: boolean;
  readonly genderHint: VoiceGenderHint | null;
}

export interface PiperVoiceDescriptor {
  readonly id: string;
  readonly label: string;
  readonly language: string;
  readonly genderHint: VoiceGenderHint;
  readonly installed: boolean;
  readonly modelName: string;
  readonly quality: string;
}

export interface EdgeVoiceDescriptor {
  readonly id: string;
  readonly label: string;
  readonly language: string;
  readonly genderHint: VoiceGenderHint;
  readonly contentCategories?: readonly string[];
  readonly personalities?: readonly string[];
  readonly multilingual?: boolean;
}

export interface CustomVoiceProfile {
  readonly id: string;
  readonly name: string;
  readonly language: string;
  readonly genderHint: VoiceGenderHint;
  readonly durationSeconds: number;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly referencePath: string;
  readonly processingState: CustomVoiceProcessingState;
  readonly processingError: string | null;
  readonly engineId: string | null;
}

export interface VoiceCloneEngineStatus {
  readonly available: boolean;
  readonly engineId: string;
  readonly label: string;
  readonly modelLoaded: boolean;
  readonly detail: string;
  readonly dataDir?: string;
  readonly voiceCacheDir?: string;
  readonly device?: string;
  readonly piperAvailable?: boolean;
  readonly gttsAvailable?: boolean;
  readonly xttsEnabled?: boolean;
  readonly engineMode?: "lightweight" | "xtts-enabled";
  readonly piperLoadedVoices?: number;
}

export interface VoiceConversationSnapshot {
  readonly phase: VoiceConversationPhase;
  readonly transcript: string;
  readonly interimTranscript: string;
  readonly response: string;
  readonly responseEmotion: VoiceResponseEmotion;
  readonly responseReaction: CharacterReactionDirective | null;
  readonly error: string | null;
  readonly notice: string | null;
  readonly microphoneLevel: number;
  readonly outputLevel: number;
  readonly recognitionAvailable: boolean;
  readonly synthesisAvailable: boolean;
  readonly agentLabel: string;
  readonly voices: readonly VoiceDescriptor[];
  readonly piperVoices: readonly PiperVoiceDescriptor[];
  readonly edgeVoices: readonly EdgeVoiceDescriptor[];
  readonly customVoices: readonly CustomVoiceProfile[];
  readonly cloneEngine: VoiceCloneEngineStatus;
  readonly continuousSessionActive: boolean;
  readonly pushToTalkArmed: boolean;
  readonly detectedInputLanguage: string | null;
  readonly recognitionEngine: SpeechRecognitionEngine | null;
  readonly playbackState: VoicePlaybackState;
  readonly consecutiveNoSpeechCount: number;
}

export interface VoiceConversationOptions {
  /** Legacy alias retained for older synthesis services. Mirrors inputLanguage unless a reply is being spoken. */
  readonly language: string;
  readonly inputMode: VoiceInputMode;
  readonly inputLanguage: string;
  readonly replyLanguageMode: VoiceReplyLanguageMode;
  readonly replyLanguage: string;
  readonly whisperModel: WhisperModelSize;
  readonly voiceEnabled: boolean;
  readonly voiceSource: VoiceOutputSource;
  readonly voiceURI: string | null;
  readonly piperVoiceId: string | null;
  readonly edgeVoiceId: string | null;
  readonly edgeVoiceByLanguage: Readonly<Record<string, string>>;
  readonly edgeFallbackSource: EdgeFallbackSource;
  readonly customVoiceProfileId: string | null;
  readonly preferredGender: VoiceGenderHint;
  readonly rate: number;
  readonly pitch: number;
  readonly mode: VoiceConversationMode;
  readonly silenceTimeoutMs: number;
  readonly pushToTalkEnabled: boolean;
  readonly memoryMode: VoiceMemoryMode;
  readonly gttsTld: string;
  readonly casualStopCommandsEnabled: boolean;
  readonly noSpeechPromptEnabled: boolean;
  readonly noSpeechRetryLimit: number;
  readonly noSpeechTimeoutMs: number;
  readonly personalityContext?: string;
}

export interface VoiceAgentRequest {
  readonly text: string;
  readonly originalText?: string;
  /** Legacy locale. For Beta.2 this is the effective reply locale. */
  readonly language: string;
  readonly inputLanguage?: string;
  readonly detectedInputLanguage?: string;
  readonly replyLanguage?: string;
  readonly replyLanguageMode?: VoiceReplyLanguageMode;
  readonly recognitionEngine?: SpeechRecognitionEngine;
  readonly createdAt: number;
  readonly mode: VoiceConversationMode;
  readonly memoryMode: VoiceMemoryMode;
  readonly sessionId: string;
  /** Structured/relevant memory supplied by MemoryAwareVoiceAgent for provider connectors. */
  readonly memoryContext?: string;
  readonly casualStopCommandsEnabled?: boolean;
  readonly characterGender?: VoiceGenderHint;
  readonly personalityContext?: string;
}

export type VoiceConversationAction = "end-casual-session";

export interface VoiceAgentResponse {
  readonly text: string;
  readonly source: string;
  readonly emotion?: VoiceResponseEmotion;
  readonly audioClipId?: string;
  readonly notice?: string;
  readonly conversationAction?: VoiceConversationAction;
  readonly presetId?: string;
  readonly reaction?: CharacterReactionDirective | null;
  readonly memoryProposals?: readonly MemoryProposal[];
  readonly taskIntent?: TaskIntentProposal | null;
}

export interface VoiceConversationAgent {
  readonly id: string;
  readonly label: string;
  respond(request: VoiceAgentRequest): Promise<VoiceAgentResponse>;
}

export interface VoiceLanguagePreferenceUpdate {
  readonly replyLanguageMode?: VoiceReplyLanguageMode;
  readonly replyLanguage?: string;
}

export type VoiceConversationListener = (snapshot: VoiceConversationSnapshot) => void;

export interface VoiceActivityVisualState {
  readonly mode: "hidden" | "listening" | "thinking" | "speaking" | "error";
  readonly level: number;
  readonly continuous: boolean;
}
