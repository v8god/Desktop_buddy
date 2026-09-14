import { continuousConversationGreeting } from "../../config/ConversationPresets";
import { applyReactionVoiceProsody } from "../../ai/reactions/CharacterReactionPolicy";
import { BrowserSpeechRecognitionAdapter } from "./BrowserSpeechRecognitionAdapter";
import { BrowserSpeechSynthesisService } from "./BrowserSpeechSynthesisService";
import { CustomVoiceProfileService, type SaveCustomVoiceProfileInput } from "./CustomVoiceProfileService";
import { GTtsSynthesisService } from "./GTtsSynthesisService";
import { EdgeTtsSynthesisService } from "./EdgeTtsSynthesisService";
import {
  canonicalLanguageTag,
  detectLikelyLanguage,
  effectiveReplyLanguage,
  resolveLanguageIntent,
} from "./LanguageIntentResolver";
import {
  MultilingualSpeechRecognitionService,
  type MultilingualRecognitionResult,
} from "./MultilingualSpeechRecognitionService";
import { LocalDemoVoiceAgent } from "./LocalDemoVoiceAgent";
import { LocalVoiceCloneSynthesisService } from "./LocalVoiceCloneSynthesisService";
import { MicrophoneLevelMonitor } from "./MicrophoneLevelMonitor";
import { PiperVoiceSynthesisService } from "./PiperVoiceSynthesisService";
import { PreGeneratedVoicePackSynthesisService } from "./PreGeneratedVoicePackSynthesisService";
import { cleanRecognizedSpeech, sanitizeAssistantText } from "./SpeechTextSanitizer";
import { noSpeechPrompt } from "./CharacterLanguageStyle";
import { detectCasualStopPresetId } from "./ConversationPresetLibrary";
import type {
  CustomVoiceProfile,
  VoiceConversationAgent,
  VoiceConversationListener,
  VoiceConversationOptions,
  VoiceConversationSnapshot,
  CharacterReactionDirective,
  SpeechRecognitionEngine,
  VoiceLanguagePreferenceUpdate,
  VoiceResponseEmotion,
  VoiceOutputSource,
} from "./VoiceConversationTypes";

const EMPTY_SNAPSHOT: VoiceConversationSnapshot = {
  phase: "idle",
  transcript: "",
  interimTranscript: "",
  response: "",
  responseEmotion: "neutral",
  responseReaction: null,
  error: null,
  notice: null,
  microphoneLevel: 0,
  outputLevel: 0,
  recognitionAvailable: false,
  synthesisAvailable: false,
  agentLabel: "Local response library",
  voices: [],
  piperVoices: [],
  edgeVoices: [],
  customVoices: [],
  cloneEngine: {
    available: false,
    engineId: "desktop-buddy-local-voice",
    label: "Desktop Buddy local voice engine",
    modelLoaded: false,
    detail: "The optional local voice engine is not running.",
    piperAvailable: false,
  },
  continuousSessionActive: false,
  pushToTalkArmed: false,
  detectedInputLanguage: null,
  recognitionEngine: null,
  playbackState: "idle",
  consecutiveNoSpeechCount: 0,
};


interface SpeechInputResult {
  readonly text: string;
  readonly rawText: string;
  readonly language: string;
  readonly confidence: number;
  readonly engine: SpeechRecognitionEngine;
}

interface ActiveRecognitionSession {
  stop(): void;
  abort(): void;
}

interface PlaybackRecord {
  readonly text: string;
  readonly emotion: VoiceResponseEmotion;
  readonly reaction: CharacterReactionDirective | null;
  readonly options: VoiceConversationOptions;
  readonly restartAfter: boolean;
  readonly audioClipId?: string;
}

interface OptionalPlaybackControls {
  pause?: () => boolean | void | Promise<boolean | void>;
  resume?: () => boolean | void | Promise<boolean | void>;
}

const VOICE_ACTIVITY_THRESHOLD = 0.055;
const CONTINUOUS_RESTART_DELAY_MS = 450;
const MIN_READY_CAPTURE_MS = 650;
const RECOGNITION_READY_FALLBACK_MS = 450;

export class VoiceConversationController {
  private readonly recognition = new BrowserSpeechRecognitionAdapter();
  private readonly multilingualRecognition = new MultilingualSpeechRecognitionService();
  private readonly microphone = new MicrophoneLevelMonitor();
  private readonly systemSynthesis = new BrowserSpeechSynthesisService();
  private readonly customSynthesis = new LocalVoiceCloneSynthesisService();
  private readonly piperSynthesis = new PiperVoiceSynthesisService();
  private readonly gttsSynthesis = new GTtsSynthesisService();
  private readonly edgeSynthesis = new EdgeTtsSynthesisService();
  private readonly voicePackSynthesis = new PreGeneratedVoicePackSynthesisService();
  private readonly profiles = new CustomVoiceProfileService();
  private readonly listeners = new Set<VoiceConversationListener>();
  private snapshot: VoiceConversationSnapshot = EMPTY_SNAPSHOT;
  private operation = 0;
  private disposed = false;
  private lastLevelUpdateAt = 0;
  private activeRecognition: ActiveRecognitionSession | null = null;
  private activeRecognitionResult: Promise<SpeechInputResult> | null = null;
  private activeRecognitionEngine: SpeechRecognitionEngine | null = null;
  private silenceTimer: number | null = null;
  private lastVoiceActivityAt = 0;
  private speechDetected = false;
  private turnClosing = false;
  private continuousRequested = false;
  private continuousGreetingPlayed = false;
  private currentOptions: VoiceConversationOptions | null = null;
  private readonly sessionId = createSessionId();
  private recognitionReadyAt = 0;
  private recognitionReadyTimer: number | null = null;
  private delayedStopTimer: number | null = null;
  private preferenceUpdateHandler: ((update: VoiceLanguagePreferenceUpdate) => void) | null = null;
  private consecutiveNoSpeechCount = 0;
  private recognitionTurnId = 0;
  private activePlayback: PlaybackRecord | null = null;
  private pausedPlayback: PlaybackRecord | null = null;
  private activePlaybackSource: VoiceOutputSource | null = null;
  private playbackPausedNatively = false;
  private voiceOutputEnabled = true;

  constructor(private agent: VoiceConversationAgent = new LocalDemoVoiceAgent()) {}

  getSnapshot(): VoiceConversationSnapshot {
    return this.snapshot;
  }

  updateRuntimeOptions(options: VoiceConversationOptions): void {
    const activeMode = this.currentOptions?.mode ?? options.mode;
    this.currentOptions = { ...options, mode: activeMode };
    this.voiceOutputEnabled = options.voiceEnabled;
  }

  subscribe(listener: VoiceConversationListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  async initialize(): Promise<void> {
    const [voices, customVoices, cloneEngine, edgeVoices] = await Promise.all([
      this.systemSynthesis.listVoices(),
      this.profiles.list(),
      this.profiles.getEngineStatus({ probeWhenStopped: false }),
      this.edgeSynthesis.listVoices().catch(() => []),
    ]);
    let piperVoices = this.snapshot.piperVoices;
    if (cloneEngine.available) {
      try { piperVoices = await this.piperSynthesis.listVoices(); } catch { piperVoices = []; }
    }
    this.update({
      recognitionAvailable: this.recognition.available || this.multilingualRecognition.available,
      synthesisAvailable: this.systemSynthesis.available || cloneEngine.available || edgeVoices.length > 0,
      voices,
      piperVoices,
      edgeVoices,
      customVoices,
      cloneEngine,
      agentLabel: this.agent.label,
    });
  }

  setAgent(agent: VoiceConversationAgent): void {
    this.agent = agent;
    this.update({ agentLabel: agent.label });
  }

  setLanguagePreferenceUpdateHandler(
    handler: ((update: VoiceLanguagePreferenceUpdate) => void) | null,
  ): void {
    this.preferenceUpdateHandler = handler;
  }

  async refreshEdgeVoices(): Promise<void> {
    const edgeVoices = await this.edgeSynthesis.listVoices();
    this.update({
      edgeVoices,
      synthesisAvailable: this.systemSynthesis.available || this.snapshot.cloneEngine.available || edgeVoices.length > 0,
      notice: `Loaded ${edgeVoices.length} Edge neural voices.`,
    });
  }

  async startListening(options: VoiceConversationOptions): Promise<void> {
    if (this.disposed) return;
    const serial = ++this.operation;
    this.cancelResources();
    this.currentOptions = options;
    this.voiceOutputEnabled = options.voiceEnabled;
    this.consecutiveNoSpeechCount = 0;
    this.continuousRequested = options.mode === "continuous";
    this.update({
      phase: "requesting-permission",
      transcript: "",
      interimTranscript: "",
      response: "",
      responseEmotion: "neutral",
      responseReaction: null,
      error: null,
      notice: null,
      microphoneLevel: 0,
      outputLevel: 0,
      continuousSessionActive: this.continuousRequested,
      consecutiveNoSpeechCount: 0,
      playbackState: "idle",
    });

    if (this.continuousRequested && !this.continuousGreetingPlayed) {
      this.continuousGreetingPlayed = true;
      const greeting = continuousConversationGreeting(
        options.replyLanguage || options.inputLanguage || options.language,
        options.preferredGender,
      );
      this.update({ response: greeting.text, responseEmotion: greeting.emotion });
      if (options.voiceEnabled && this.voiceOutputEnabled) {
        await this.speak(greeting.text, greeting.emotion, options, serial, true, greeting.id, undefined, null);
      } else {
        await this.beginListeningTurn(options, serial);
      }
      return;
    }

    await this.beginListeningTurn(options, serial);
  }

  async stopListeningAndProcess(options?: VoiceConversationOptions): Promise<void> {
    if (this.snapshot.phase !== "listening" || this.turnClosing) return;
    const resolvedOptions = options ?? this.currentOptions ?? undefined;
    const elapsed = performance.now() - this.recognitionReadyAt;
    const remaining = Math.max(0, MIN_READY_CAPTURE_MS - elapsed);
    if (remaining > 0) {
      if (this.delayedStopTimer !== null) window.clearTimeout(this.delayedStopTimer);
      this.update({ notice: "Finishing the microphone warm-up so the first words are not clipped…" });
      this.delayedStopTimer = window.setTimeout(() => {
        this.delayedStopTimer = null;
        void this.finishCurrentTurn(resolvedOptions);
      }, remaining);
      return;
    }
    await this.finishCurrentTurn(resolvedOptions);
  }

  setPushToTalkArmed(armed: boolean): void {
    this.update({ pushToTalkArmed: armed });
  }

  setMemoryMode(memoryMode: VoiceConversationOptions["memoryMode"]): void {
    if (this.currentOptions) {
      this.currentOptions = { ...this.currentOptions, memoryMode };
    }
  }

  endContinuousConversation(): void {
    this.continuousRequested = false;
    this.continuousGreetingPlayed = false;
    this.cancel();
  }

  async submitText(text: string, options: VoiceConversationOptions): Promise<void> {
    const normalized = text.trim();
    if (!normalized || this.disposed) return;
    const serial = ++this.operation;
    this.cancelResources();
    this.currentOptions = options;
    this.voiceOutputEnabled = options.voiceEnabled;
    this.consecutiveNoSpeechCount = 0;
    this.continuousRequested = options.mode === "continuous";
    this.update({ continuousSessionActive: this.continuousRequested, consecutiveNoSpeechCount: 0 });
    await this.processText(normalized, options, serial, "typed");
  }

  async repeatResponse(options: VoiceConversationOptions): Promise<void> {
    await this.restartResponse(options);
  }

 
  /**
   * Speaks a low-priority proactive Companion line through the currently
   * selected voice pipeline. It never interrupts listening, thinking, an
   * existing reply, push-to-talk, or a continuous conversation. User actions
   * still win because startListening/submitText cancel this playback normally.
   */
  async speakCompanionMessage(
    text: string,
    emotion: VoiceResponseEmotion,
    options: VoiceConversationOptions,
    reaction: CharacterReactionDirective | null = null,
  ): Promise<boolean> {
    const safeText = sanitizeAssistantText(text);
    if (
      this.disposed ||
      !safeText ||
      this.snapshot.phase !== "idle" ||
      this.snapshot.continuousSessionActive ||
      this.snapshot.pushToTalkArmed ||
      !options.voiceEnabled ||
      !this.voiceOutputEnabled
    ) {
      return false;
    }

    const serial = ++this.operation;
    const spokenOptions: VoiceConversationOptions = { ...options, mode: "manual" };
    this.update({
      responseEmotion: emotion,
      responseReaction: reaction,
      error: null,
      notice: null,
    });
    await this.speak(
      safeText,
      emotion,
      spokenOptions,
      serial,
      false,
      undefined,
      undefined,
      reaction,
    );
    return serial === this.operation && this.getSnapshot().phase !== "error";
  }
 pauseSpeaking(): void {
    if (this.snapshot.phase !== "speaking" || this.snapshot.playbackState !== "playing" || !this.activePlayback) return;
    const source = this.activePlaybackSource ?? this.activePlayback.options.voiceSource;
    let pausedNatively = false;

    if (source === "edge") {
      pausedNatively = this.edgeSynthesis.pause();
    } else if (source === "system" && typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.pause();
      pausedNatively = true;
    } else {
      pausedNatively = invokeOptionalPlaybackControl(this.serviceForSource(source), "pause");
    }

    this.pausedPlayback = this.activePlayback;
    this.playbackPausedNatively = pausedNatively;
    if (!pausedNatively) {
      ++this.operation;
      this.cancelSynthesisResources();
    }
    this.update({
      phase: "speaking",
      playbackState: "paused",
      outputLevel: 0,
      notice: pausedNatively
        ? "Speech paused."
        : "Speech paused. This voice engine will restart the current reply when you resume.",
    });
  }

  async resumeSpeaking(): Promise<void> {
    if (this.snapshot.playbackState !== "paused" || !this.pausedPlayback) return;
    const record = this.pausedPlayback;
    const source = this.activePlaybackSource ?? record.options.voiceSource;

    if (this.playbackPausedNatively) {
      let resumed = false;
      if (source === "edge") {
        resumed = await this.edgeSynthesis.resume();
      } else if (source === "system" && typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.resume();
        resumed = true;
      } else {
        resumed = await invokeOptionalPlaybackControlAsync(this.serviceForSource(source), "resume");
      }
      if (resumed) {
        this.pausedPlayback = null;
        this.playbackPausedNatively = false;
        this.update({ playbackState: "playing", outputLevel: 0.35, notice: "Speech resumed." });
        return;
      }
    }

    const serial = ++this.operation;
    this.cancelSynthesisResources();
    this.pausedPlayback = null;
    this.playbackPausedNatively = false;
    await this.speak(
      record.text,
      record.emotion,
      record.options,
      serial,
      record.restartAfter,
      record.audioClipId,
      "Speech resumed from the beginning because this voice engine does not support exact pausing.",
      record.reaction,
    );
  }

  async interruptSpeaking(options?: VoiceConversationOptions): Promise<void> {
    if (this.snapshot.phase !== "speaking") return;
    const serial = ++this.operation;
    const resolvedOptions = options ?? this.currentOptions ?? this.activePlayback?.options ?? null;
    this.cancelSynthesisResources();
    this.activePlayback = null;
    this.pausedPlayback = null;
    this.activePlaybackSource = null;
    this.playbackPausedNatively = false;
    this.update({
      phase: "idle",
      playbackState: "idle",
      outputLevel: 0,
      notice: "Speech stopped. You can give a new instruction now.",
    });

    if (resolvedOptions && this.continuousRequested && resolvedOptions.mode === "continuous") {
      this.update({ continuousSessionActive: true });
      await delay(CONTINUOUS_RESTART_DELAY_MS);
      if (serial === this.operation && this.continuousRequested) {
        await this.beginListeningTurn(resolvedOptions, serial);
      }
    }
  }

  async restartResponse(options: VoiceConversationOptions): Promise<void> {
    if (!this.snapshot.response || !options.voiceEnabled || !this.voiceOutputEnabled) return;
    const serial = ++this.operation;
    this.cancelSynthesisResources();
    this.pausedPlayback = null;
    this.playbackPausedNatively = false;
    const replyLanguage = effectiveReplyLanguage(
      options.replyLanguageMode,
      options.replyLanguage,
      this.snapshot.detectedInputLanguage ?? options.inputLanguage,
    );
    await this.speak(
      this.snapshot.response,
      this.snapshot.responseEmotion,
      { ...options, language: replyLanguage, replyLanguage },
      serial,
      this.continuousRequested && options.mode === "continuous",
      undefined,
      "Restarted the current reply from the beginning.",
      this.snapshot.responseReaction,
    );
  }

  async saveCustomVoiceProfile(input: SaveCustomVoiceProfileInput): Promise<CustomVoiceProfile> {
    const profile = await this.profiles.save(input);
    const customVoices = await this.profiles.list();
    this.update({ customVoices });
    return customVoices.find(item => item.id === profile.id) ?? profile;
  }

  async processCustomVoiceProfile(id: string): Promise<void> {
    const profile = this.snapshot.customVoices.find(item => item.id === id);
    if (!profile) throw new Error("Custom voice profile not found.");
    await this.profiles.processWithLocalEngine(profile);
    await this.refreshVoiceEngine();
    this.update({ customVoices: await this.profiles.list() });
  }

  async deleteCustomVoiceProfile(id: string): Promise<void> {
    await this.profiles.remove(id);
    this.update({ customVoices: await this.profiles.list() });
  }

  async startLightweightVoiceEngine(): Promise<void> {
    const cloneEngine = await this.profiles.startLightweightEngine();
    let piperVoices = this.snapshot.piperVoices;
    try { piperVoices = await this.piperSynthesis.listVoices(); } catch { piperVoices = []; }
    this.update({ cloneEngine, piperVoices, synthesisAvailable: true });
  }

  async enableXttsEngine(): Promise<void> {
    const cloneEngine = await this.profiles.enableXtts();
    let piperVoices = this.snapshot.piperVoices;
    try { piperVoices = await this.piperSynthesis.listVoices(); } catch { piperVoices = []; }
    this.update({ cloneEngine, piperVoices, synthesisAvailable: true });
  }

  async disableXttsEngine(): Promise<void> {
    const cloneEngine = await this.profiles.disableXtts();
    this.update({ cloneEngine });
  }

  async stopLocalVoiceEngine(): Promise<void> {
    this.customSynthesis.cancel();
    this.piperSynthesis.cancel();
    this.gttsSynthesis.cancel();
    this.edgeSynthesis.cancel();
    const cloneEngine = await this.profiles.stopEngine();
    this.update({ cloneEngine, piperVoices: [] });
  }

  async refreshVoiceEngine(): Promise<void> {
    const cloneEngine = await this.profiles.getEngineStatus();
    let piperVoices = this.snapshot.piperVoices;
    if (cloneEngine.available) {
      try { piperVoices = await this.piperSynthesis.listVoices(); } catch { piperVoices = []; }
    }
    this.update({
      cloneEngine,
      piperVoices,
      synthesisAvailable: this.systemSynthesis.available || cloneEngine.available || this.snapshot.edgeVoices.length > 0,
    });
  }

  async installPiperVoice(voiceId: string): Promise<void> {
    await this.profiles.ensureEngineRunning();
    const piperVoices = await this.piperSynthesis.installVoice(voiceId);
    this.update({ piperVoices, cloneEngine: await this.profiles.getEngineStatus() });
  }

  cancel(): void {
    ++this.operation;
    this.continuousRequested = false;
    this.continuousGreetingPlayed = false;
    this.currentOptions = null;
    this.consecutiveNoSpeechCount = 0;
    this.cancelResources();
    this.update({
      phase: "idle",
      interimTranscript: "",
      error: null,
      notice: null,
      microphoneLevel: 0,
      outputLevel: 0,
      continuousSessionActive: false,
      pushToTalkArmed: false,
      playbackState: "idle",
      consecutiveNoSpeechCount: 0,
    });
  }

  async setVoiceOutputEnabled(
    enabled: boolean,
    options?: VoiceConversationOptions,
  ): Promise<void> {
    this.voiceOutputEnabled = enabled;
    const resolvedOptions = options ?? this.currentOptions ?? null;
    if (resolvedOptions) {
      this.currentOptions = { ...resolvedOptions, voiceEnabled: enabled };
    }
    if (enabled) {
      this.update({ notice: "Voice output enabled." });
      return;
    }

    if (this.snapshot.phase !== "speaking" && this.snapshot.playbackState !== "paused") {
      this.update({ notice: "Voice output muted." });
      return;
    }

    const serial = ++this.operation;
    this.cancelSynthesisResources();
    this.activePlayback = null;
    this.pausedPlayback = null;
    this.activePlaybackSource = null;
    this.playbackPausedNatively = false;
    this.update({
      phase: "idle",
      playbackState: "idle",
      outputLevel: 0,
      notice: "Voice output muted. Speech stopped.",
    });

    if (resolvedOptions && this.continuousRequested && resolvedOptions.mode === "continuous") {
      const silentOptions = { ...resolvedOptions, voiceEnabled: false };
      this.currentOptions = silentOptions;
      this.update({ continuousSessionActive: true });
      await delay(CONTINUOUS_RESTART_DELAY_MS);
      if (serial === this.operation && this.continuousRequested) {
        await this.beginListeningTurn(silentOptions, serial);
      }
    }
  }

  stopSpeaking(): void {
    if (this.snapshot.phase !== "speaking" && this.snapshot.playbackState !== "paused") return;
    ++this.operation;
    this.continuousRequested = false;
    this.continuousGreetingPlayed = false;
    this.cancelSynthesisResources();
    this.activePlayback = null;
    this.pausedPlayback = null;
    this.activePlaybackSource = null;
    this.playbackPausedNatively = false;
    this.update({
      phase: "idle",
      playbackState: "idle",
      outputLevel: 0,
      continuousSessionActive: false,
    });
  }

  dispose(): void {
    this.disposed = true;
    this.cancel();
    this.listeners.clear();
  }

  private async beginListeningTurn(options: VoiceConversationOptions, serial: number): Promise<void> {
    if (serial !== this.operation || this.disposed) return;
    const turnId = ++this.recognitionTurnId;
    this.turnClosing = false;
    this.speechDetected = false;
    this.lastVoiceActivityAt = performance.now();
    this.recognitionReadyAt = 0;
    this.clearSilenceTimer();
    if (this.recognitionReadyTimer !== null) {
      window.clearTimeout(this.recognitionReadyTimer);
      this.recognitionReadyTimer = null;
    }

    // Browser recognition may finish asynchronously after an empty turn.
    // Abort leftovers and identify this microphone attempt independently so
    // stale callbacks cannot close a newly armed listening session.
    this.activeRecognition?.abort();
    this.activeRecognition = null;
    this.activeRecognitionResult = null;
    this.activeRecognitionEngine = null;
    this.recognition.abort();

    try {
      if (options.inputMode === "auto-multilingual") {
        if (!this.multilingualRecognition.available) {
          this.update({
            phase: "error",
            microphoneLevel: 0,
            error: "Automatic multilingual recognition is unavailable in this runtime. Use browser recognition or install the optional local recognizer.",
          });
          return;
        }
        // Use one microphone stream for recording and level/silence detection.
        // Opening a second getUserMedia stream can fail on exclusive devices.
        const session = await this.multilingualRecognition.start(
          options.whisperModel,
          level => this.handleMicrophoneLevel(level, serial, options, turnId),
        );
        if (!this.isRecognitionTurnActive(serial, turnId)) {
          session.abort();
          return;
        }
        this.activeRecognition = session;
        this.activeRecognitionEngine = "local-whisper";
        this.activeRecognitionResult = session.result.then(result => multilingualResult(result, options.inputLanguage));
        this.recognitionReadyAt = performance.now();
        this.update({
          phase: "listening",
          error: null,
          notice: "Listening in automatic multilingual mode. Audio stays local and is transcribed after you stop speaking.",
          recognitionEngine: "local-whisper",
        });
        this.configureContinuousSilenceTimer(options, serial, turnId);
        void session.result.catch(caught => {
          if (!this.isRecognitionTurnActive(serial, turnId) || this.turnClosing) return;
          if (isNoSpeechError(caught)) {
            void this.finishCurrentTurn(options, turnId);
            return;
          }
          this.microphone.stop();
          this.update({ phase: "error", microphoneLevel: 0, error: conciseSpeechError(caught) });
        });
        return;
      }

      await this.microphone.start(level => this.handleMicrophoneLevel(level, serial, options, turnId));
      if (!this.isRecognitionTurnActive(serial, turnId)) return;

      if (!this.recognition.available) {
        this.microphone.stop();
        this.update({
          phase: "error",
          microphoneLevel: 0,
          error: "Browser speech recognition is unavailable in this WebView2 runtime. Type your message or select automatic multilingual input.",
        });
        return;
      }

      const markRecognitionReady = () => {
        if (!this.isRecognitionTurnActive(serial, turnId) || this.snapshot.phase === "listening") return;
        this.recognitionReadyAt = performance.now();
        this.update({
          phase: "listening",
          error: null,
          notice: "Listening now — speak after the bars turn blue.",
          recognitionEngine: "browser",
        });
      };

      const recognition = this.recognition.start(options.inputLanguage || options.language, {
        onTranscript: (finalText, interimText) => {
          if (!this.isRecognitionTurnActive(serial, turnId)) return;
          markRecognitionReady();
          if (`${finalText} ${interimText}`.trim()) {
            this.speechDetected = true;
            this.lastVoiceActivityAt = performance.now();
          }
          this.update({
            transcript: cleanRecognizedSpeech(finalText).text,
            interimTranscript: cleanRecognizedSpeech(interimText).text,
          });
        },
        onAudioStarted: markRecognitionReady,
        onSpeechStarted: () => {
          markRecognitionReady();
          this.speechDetected = true;
          this.lastVoiceActivityAt = performance.now();
        },
        onSpeechEnded: () => { this.lastVoiceActivityAt = performance.now(); },
      });

      this.activeRecognition = recognition;
      this.activeRecognitionEngine = "browser";
      this.activeRecognitionResult = recognition.result.then(text => ({
        text,
        rawText: text,
        language: options.inputLanguage || options.language,
        confidence: 1,
        engine: "browser" as const,
      }));
      this.update({
        phase: "requesting-permission",
        error: null,
        notice: "Starting microphone… wait for the blue listening bars before speaking.",
        recognitionEngine: "browser",
      });
      this.recognitionReadyTimer = window.setTimeout(markRecognitionReady, RECOGNITION_READY_FALLBACK_MS);
      this.configureContinuousSilenceTimer(options, serial, turnId);

      void recognition.result.catch(caught => {
        if (!this.isRecognitionTurnActive(serial, turnId) || this.turnClosing) return;
        if (isNoSpeechError(caught)) {
          void this.finishCurrentTurn(options, turnId);
          return;
        }
        this.microphone.stop();
        this.update({ phase: "error", microphoneLevel: 0, error: conciseSpeechError(caught) });
      });
    } catch (caught) {
      if (!this.isRecognitionTurnActive(serial, turnId)) return;
      this.microphone.stop();
      this.update({ phase: "error", microphoneLevel: 0, error: conciseSpeechError(caught) });
    }
  }

  private configureContinuousSilenceTimer(
    options: VoiceConversationOptions,
    serial: number,
    turnId: number,
  ): void {
    if (options.mode !== "continuous") return;
    this.silenceTimer = window.setInterval(() => {
      if (!this.isRecognitionTurnActive(serial, turnId) || this.turnClosing) return;
      const now = performance.now();
      if (
        this.speechDetected
        && now - this.lastVoiceActivityAt >= options.silenceTimeoutMs
      ) {
        void this.finishCurrentTurn(options, turnId);
        return;
      }
      if (
        !this.speechDetected
        && this.recognitionReadyAt > 0
        && now - this.recognitionReadyAt >= options.noSpeechTimeoutMs
      ) {
        void this.finishCurrentTurn(options, turnId);
      }
    }, 120);
  }

  private async finishCurrentTurn(
    options?: VoiceConversationOptions,
    expectedTurnId: number = this.recognitionTurnId,
  ): Promise<void> {
    if (
      !options
      || expectedTurnId !== this.recognitionTurnId
      || this.turnClosing
      || !this.activeRecognitionResult
    ) return;
    this.turnClosing = true;
    this.clearSilenceTimer();
    if (this.recognitionReadyTimer !== null) {
      window.clearTimeout(this.recognitionReadyTimer);
      this.recognitionReadyTimer = null;
    }
    const serial = this.operation;
    const resultPromise = this.activeRecognitionResult;
    const engine = this.activeRecognitionEngine;
    this.activeRecognition?.stop();
    if (engine === "local-whisper") {
      this.update({ phase: "thinking", notice: "Transcribing the recording locally and detecting its language…" });
    }
    try {
      const recognitionResult = await resultPromise;
      this.activeRecognition = null;
      this.activeRecognitionResult = null;
      this.activeRecognitionEngine = null;
      this.microphone.stop();
      this.update({
        microphoneLevel: 0,
        interimTranscript: "",
        detectedInputLanguage: recognitionResult.language,
        recognitionEngine: recognitionResult.engine,
      });
      if (!recognitionResult.text.trim()) {
        await this.handleNoSpeech(options, serial, recognitionResult.language);
        return;
      }
      this.consecutiveNoSpeechCount = 0;
      this.update({ consecutiveNoSpeechCount: 0 });
      await this.processText(recognitionResult.text, options, serial, "speech", recognitionResult);
    } catch (caught) {
      this.activeRecognition = null;
      this.activeRecognitionResult = null;
      this.activeRecognitionEngine = null;
      this.microphone.stop();
      if (isNoSpeechError(caught)) {
        await this.handleNoSpeech(options, serial, options.inputLanguage || options.language);
      } else if (!this.disposed && this.turnClosing && serial === this.operation) {
        this.update({ phase: "error", microphoneLevel: 0, error: conciseSpeechError(caught) });
      }
    } finally {
      if (expectedTurnId === this.recognitionTurnId) this.turnClosing = false;
    }
  }

  private async handleNoSpeech(
    options: VoiceConversationOptions,
    serial: number,
    detectedLanguage: string,
  ): Promise<void> {
    if (serial !== this.operation || this.disposed) return;
    const runtimeOptions = this.currentOptions ?? options;
    this.consecutiveNoSpeechCount += 1;
    const limit = Math.max(1, runtimeOptions.noSpeechRetryLimit);
    const stopContinuous = runtimeOptions.mode === "continuous"
      && this.continuousRequested
      && this.consecutiveNoSpeechCount >= limit;
    if (stopContinuous) {
      this.continuousRequested = false;
      this.continuousGreetingPlayed = false;
    }
    const replyLanguage = effectiveReplyLanguage(
      runtimeOptions.replyLanguageMode,
      runtimeOptions.replyLanguage,
      detectedLanguage || runtimeOptions.inputLanguage || runtimeOptions.language,
    );
    const prompt = noSpeechPrompt(
      replyLanguage,
      runtimeOptions.preferredGender,
      stopContinuous,
      this.consecutiveNoSpeechCount,
    );
    const spokenOptions: VoiceConversationOptions = {
      ...runtimeOptions,
      language: replyLanguage,
      replyLanguage: replyLanguage,
    };
    this.update({
      phase: runtimeOptions.noSpeechPromptEnabled && runtimeOptions.voiceEnabled && this.voiceOutputEnabled ? "speaking" : "idle",
      transcript: "",
      interimTranscript: "",
      response: prompt,
      responseEmotion: stopContinuous ? "sleepy" : "confused",
      error: null,
      notice: stopContinuous
        ? `Continuous listening stopped after ${this.consecutiveNoSpeechCount} empty attempts.`
        : `Nothing was detected. Attempt ${this.consecutiveNoSpeechCount} of ${limit}.`,
      microphoneLevel: 0,
      outputLevel: 0,
      consecutiveNoSpeechCount: this.consecutiveNoSpeechCount,
      continuousSessionActive: !stopContinuous && this.continuousRequested,
    });

    if (runtimeOptions.noSpeechPromptEnabled && runtimeOptions.voiceEnabled && this.voiceOutputEnabled) {
      await this.speak(
        prompt,
        stopContinuous ? "sleepy" : "confused",
        spokenOptions,
        serial,
        !stopContinuous && runtimeOptions.mode === "continuous",
      );
      return;
    }

    if (!stopContinuous && runtimeOptions.mode === "continuous" && this.continuousRequested) {
      await delay(CONTINUOUS_RESTART_DELAY_MS);
      if (serial === this.operation && this.continuousRequested) {
        await this.beginListeningTurn(spokenOptions, serial);
      }
    } else {
      this.update({ phase: "idle", continuousSessionActive: false });
    }
  }

  private async processText(
    text: string,
    options: VoiceConversationOptions,
    serial: number,
    inputSource: "typed" | "speech",
    recognitionResult?: SpeechInputResult,
  ): Promise<void> {
    const runtimeOptions: VoiceConversationOptions = this.currentOptions
      ? { ...options, ...this.currentOptions, mode: options.mode }
      : options;
    this.consecutiveNoSpeechCount = 0;
    this.update({ consecutiveNoSpeechCount: 0 });
    const speechCleanup = inputSource === "speech" && recognitionResult?.engine !== "local-whisper"
      ? cleanRecognizedSpeech(text)
      : { text: text.trim(), recognizerCensoredWord: false };
    const cleanedText = speechCleanup.text;
    const detected = recognitionResult
      ? { language: recognitionResult.language, confidence: recognitionResult.confidence, mixed: false }
      : detectLikelyLanguage(cleanedText, runtimeOptions.inputLanguage || runtimeOptions.language);
    const detectedInputLanguage = detected.language || runtimeOptions.inputLanguage || runtimeOptions.language;
    const languageIntent = resolveLanguageIntent(cleanedText, {
      replyLanguageMode: runtimeOptions.replyLanguageMode,
      replyLanguage: runtimeOptions.replyLanguage,
      detectedInputLanguage,
      speakerGender: runtimeOptions.preferredGender,
    });

    let replyLanguageMode = languageIntent?.mode ?? runtimeOptions.replyLanguageMode;
    let configuredReplyLanguage = languageIntent?.language ?? runtimeOptions.replyLanguage;
    if (languageIntent?.persistent) {
      const update: VoiceLanguagePreferenceUpdate = {
        replyLanguageMode,
        replyLanguage: configuredReplyLanguage,
      };
      this.preferenceUpdateHandler?.(update);
      this.currentOptions = {
        ...(this.currentOptions ?? options),
        replyLanguageMode,
        replyLanguage: configuredReplyLanguage,
      };
    }
    const resolvedReplyLanguage = effectiveReplyLanguage(
      replyLanguageMode,
      configuredReplyLanguage,
      detectedInputLanguage,
    );
    if (replyLanguageMode === "follow-input") configuredReplyLanguage = resolvedReplyLanguage;
    const requestText = languageIntent?.remainingText || cleanedText;
    const spokenOptions: VoiceConversationOptions = {
      ...runtimeOptions,
      language: resolvedReplyLanguage,
      replyLanguageMode,
      replyLanguage: resolvedReplyLanguage,
    };

    this.update({
      phase: "thinking",
      transcript: cleanedText,
      interimTranscript: "",
      response: "",
      responseEmotion: "neutral",
      responseReaction: null,
      error: null,
      notice: speechCleanup.recognizerCensoredWord
        ? "The browser speech recognizer censored a spoken word before Desktop Buddy received it. Type that word for exact wording, or use local multilingual recognition."
        : null,
      microphoneLevel: 0,
      outputLevel: 0.18,
      detectedInputLanguage,
      recognitionEngine: recognitionResult?.engine ?? "typed",
    });
    const forcedCasualStop = runtimeOptions.casualStopCommandsEnabled
      ? detectCasualStopPresetId(requestText)
      : null;
    if (forcedCasualStop) {
      // End the continuous microphone loop before provider/preset processing.
      // The response may still be spoken, but finishResponseCycle cannot rearm
      // listening after a deterministic stop phrase.
      this.continuousRequested = false;
      this.continuousGreetingPlayed = false;
      this.clearSilenceTimer();
    }

    try {
      const result = await this.agent.respond({
        text: requestText,
        originalText: cleanedText,
        language: resolvedReplyLanguage,
        inputLanguage: runtimeOptions.inputLanguage,
        detectedInputLanguage,
        replyLanguage: resolvedReplyLanguage,
        replyLanguageMode,
        recognitionEngine: recognitionResult?.engine ?? "typed",
        createdAt: Date.now(),
        mode: runtimeOptions.mode,
        memoryMode: this.currentOptions?.memoryMode ?? runtimeOptions.memoryMode,
        sessionId: this.sessionId,
        casualStopCommandsEnabled: runtimeOptions.casualStopCommandsEnabled,
        characterGender: runtimeOptions.preferredGender,
        personalityContext: runtimeOptions.personalityContext,
      });
      if (serial !== this.operation) return;
      const shouldEndCasual = Boolean(forcedCasualStop) || result.conversationAction === "end-casual-session";
      if (shouldEndCasual) {
        this.continuousRequested = false;
        this.continuousGreetingPlayed = false;
        this.update({ continuousSessionActive: false });
      }
      const safeText = sanitizeAssistantText(result.text);
      const emotion = result.emotion ?? "neutral";
      const notices = [
        speechCleanup.recognizerCensoredWord
          ? "The browser recognizer censored one spoken word; exact recovery was impossible."
          : null,
        languageIntent?.persistent ? `Reply language changed to ${resolvedReplyLanguage}.` : null,
        result.notice ?? null,
        shouldEndCasual ? "Casual conversation stopped." : null,
      ].filter((value): value is string => Boolean(value));
      this.update({ response: safeText, responseEmotion: emotion, responseReaction: result.reaction ?? null, notice: notices.join(" ") || null });
      if (runtimeOptions.voiceEnabled && this.voiceOutputEnabled) {
        await this.speak(
          safeText,
          emotion,
          spokenOptions,
          serial,
          !shouldEndCasual,
          result.audioClipId,
          notices.join(" ") || undefined,
          result.reaction ?? null,
        );
      } else {
        await this.finishResponseCycle(spokenOptions, serial);
      }
    } catch (caught) {
      if (serial !== this.operation) return;
      this.update({ phase: "error", outputLevel: 0, error: conciseSpeechError(caught) });
    }
  }

  private async speak(
    text: string,
    emotion: VoiceResponseEmotion,
    options: VoiceConversationOptions,
    serial: number,
    restartAfter: boolean,
    audioClipId?: string,
    notice?: string,
    reaction: CharacterReactionDirective | null = null,
  ): Promise<void> {
    const safeText = sanitizeAssistantText(text);
    const expressiveOptions = applyReactionVoiceProsody(options, reaction, emotion);
    let currentNotice = notice ?? null;
    this.activePlayback = { text: safeText, emotion, reaction, options, restartAfter, audioClipId };
    this.pausedPlayback = null;
    this.activePlaybackSource = expressiveOptions.voiceSource;
    this.playbackPausedNatively = false;
    this.update({
      phase: "speaking",
      playbackState: "playing",
      error: null,
      notice: currentNotice,
      outputLevel: 0.4,
    });
    try {
      const level = (value: number) => { if (serial === this.operation) this.update({ outputLevel: value }); };
      if (expressiveOptions.voiceSource === "custom") {
        this.activePlaybackSource = "custom";
        const profile = expressiveOptions.customVoiceProfileId
          ? this.snapshot.customVoices.find(item => item.id === expressiveOptions.customVoiceProfileId) ?? null
          : null;
        if (!profile) throw new Error("Select a custom voice profile first.");
        if (profile.processingState !== "ready") {
          throw new Error(profile.processingError ?? "This custom voice is not prepared. XTTS preparation requires sufficient RAM.");
        }
        const engine = await this.profiles.getEngineStatus();
        if (!engine.available || !engine.xttsEnabled) {
          throw new Error("XTTS is off. Press Start XTTS (heavy) in Settings before using this cloned voice.");
        }
        await this.customSynthesis.speak(safeText, profile, expressiveOptions, level);
      } else if (expressiveOptions.voiceSource === "piper") {
        this.activePlaybackSource = "piper";
        if (!expressiveOptions.piperVoiceId) throw new Error("Select a male or female Piper voice first.");
        await this.profiles.ensureEngineRunning();
        await this.piperSynthesis.speak(safeText, expressiveOptions.piperVoiceId, expressiveOptions, level);
      } else if (expressiveOptions.voiceSource === "gtts") {
        this.activePlaybackSource = "gtts";
        await this.profiles.ensureEngineRunning();
        await this.gttsSynthesis.speak(safeText, expressiveOptions, level);
      } else if (expressiveOptions.voiceSource === "edge") {
        this.activePlaybackSource = "edge";
        try {
          const outcome = await this.edgeSynthesis.speak(
            safeText,
            expressiveOptions.edgeVoiceId,
            this.snapshot.edgeVoices,
            expressiveOptions,
            level,
          );
          if (outcome.notices.length > 0) {
            currentNotice = joinNotices(currentNotice, outcome.notices.join(" "));
            this.update({ notice: currentNotice });
          }
        } catch (edgeError) {
          // Stop, Pause, and Mute deliberately invalidate the operation. They
          // are not provider failures and must never start a fallback voice.
          if (serial !== this.operation || !this.activePlayback) return;
          const edgeDetail = conciseSpeechError(edgeError);
          if (expressiveOptions.edgeFallbackSource === "none") throw new Error(edgeDetail);
          const fallbackOptions: VoiceConversationOptions = { ...expressiveOptions, voiceURI: null };
          if (expressiveOptions.edgeFallbackSource === "gtts") {
            this.setActualPlaybackSource("gtts");
            await this.profiles.ensureEngineRunning();
            await this.gttsSynthesis.speak(safeText, fallbackOptions, level);
            currentNotice = joinNotices(currentNotice, "Edge speech was unavailable, so gTTS was used for this reply.");
          } else {
            this.setActualPlaybackSource("system");
            await this.systemSynthesis.speak(safeText, fallbackOptions, emotion, level);
            currentNotice = joinNotices(currentNotice, "Edge speech was unavailable, so a Windows system voice was used for this reply.");
          }
          this.update({ notice: currentNotice });
        }
      } else if (expressiveOptions.voiceSource === "voice-pack") {
        this.activePlaybackSource = "voice-pack";
        if (audioClipId && await this.voicePackSynthesis.hasClip(audioClipId)) {
          await this.voicePackSynthesis.speak(audioClipId, expressiveOptions, level);
        } else {
          this.setActualPlaybackSource("gtts");
          currentNotice = joinNotices(currentNotice, "This response has no pre-generated custom clip, so gTTS is being used for this dynamic line.");
          this.update({ notice: currentNotice });
          await this.profiles.ensureEngineRunning();
          await this.gttsSynthesis.speak(safeText, expressiveOptions, level);
        }
      } else {
        this.activePlaybackSource = "system";
        await this.systemSynthesis.speak(safeText, expressiveOptions, emotion, level);
      }

      if (serial !== this.operation) return;
      this.activePlayback = null;
      this.pausedPlayback = null;
      this.activePlaybackSource = null;
      this.playbackPausedNatively = false;
      this.update({ outputLevel: 0, notice: currentNotice, playbackState: "idle" });
      if (restartAfter) await this.finishResponseCycle(options, serial);
      else this.update({ phase: "idle", playbackState: "idle" });
    } catch (caught) {
      if (serial !== this.operation) return;
      this.activePlayback = null;
      this.pausedPlayback = null;
      this.activePlaybackSource = null;
      this.playbackPausedNatively = false;
      this.update({ phase: "error", playbackState: "idle", outputLevel: 0, error: conciseSpeechError(caught) });
    }
  }

  private async finishResponseCycle(options: VoiceConversationOptions, serial: number): Promise<void> {
    if (this.continuousRequested && options.mode === "continuous" && serial === this.operation) {
      this.update({ phase: "idle", continuousSessionActive: true, notice: "Listening will resume…" });
      await delay(CONTINUOUS_RESTART_DELAY_MS);
      if (serial === this.operation && this.continuousRequested) await this.beginListeningTurn(options, serial);
    } else {
      this.update({ phase: "idle", continuousSessionActive: false });
    }
  }

  private setActualPlaybackSource(source: VoiceOutputSource): void {
    this.activePlaybackSource = source;
    if (this.activePlayback) {
      this.activePlayback = {
        ...this.activePlayback,
        options: { ...this.activePlayback.options, voiceSource: source },
      };
    }
  }

  private serviceForSource(source: VoiceOutputSource): unknown {
    switch (source) {
      case "custom": return this.customSynthesis;
      case "piper": return this.piperSynthesis;
      case "gtts": return this.gttsSynthesis;
      case "edge": return this.edgeSynthesis;
      case "voice-pack": return this.voicePackSynthesis;
      case "system": return this.systemSynthesis;
    }
  }

  private cancelSynthesisResources(): void {
    this.systemSynthesis.cancel();
    this.customSynthesis.cancel();
    this.piperSynthesis.cancel();
    this.gttsSynthesis.cancel();
    this.edgeSynthesis.cancel();
    this.voicePackSynthesis.cancel();
  }

  private cancelResources(): void {
    this.recognitionTurnId += 1;
    this.clearSilenceTimer();
    if (this.recognitionReadyTimer !== null) {
      window.clearTimeout(this.recognitionReadyTimer);
      this.recognitionReadyTimer = null;
    }
    if (this.delayedStopTimer !== null) {
      window.clearTimeout(this.delayedStopTimer);
      this.delayedStopTimer = null;
    }
    this.recognitionReadyAt = 0;
    this.activeRecognition?.abort();
    this.activeRecognition = null;
    this.activeRecognitionResult = null;
    this.activeRecognitionEngine = null;
    this.recognition.abort();
    this.microphone.stop();
    this.cancelSynthesisResources();
    this.activePlayback = null;
    this.pausedPlayback = null;
    this.activePlaybackSource = null;
    this.playbackPausedNatively = false;
    this.turnClosing = false;
  }

  private handleMicrophoneLevel(
    level: number,
    serial: number,
    options: VoiceConversationOptions,
    turnId: number,
  ): void {
    if (!this.isRecognitionTurnActive(serial, turnId) || this.snapshot.phase !== "listening") return;
    const now = performance.now();
    if (level >= VOICE_ACTIVITY_THRESHOLD) {
      this.lastVoiceActivityAt = now;
      if (level >= 0.12) this.speechDetected = true;
    }
    if (now - this.lastLevelUpdateAt < 45 && Math.abs(level - this.snapshot.microphoneLevel) < 0.035) return;
    this.lastLevelUpdateAt = now;
    this.update({ microphoneLevel: level });
    if (
      options.mode === "continuous" && this.speechDetected && !this.turnClosing &&
      now - this.lastVoiceActivityAt >= options.silenceTimeoutMs
    ) void this.finishCurrentTurn(options, turnId);
  }

  private isRecognitionTurnActive(serial: number, turnId: number): boolean {
    return serial === this.operation && turnId === this.recognitionTurnId && !this.disposed;
  }

  private clearSilenceTimer(): void {
    if (this.silenceTimer !== null) {
      window.clearInterval(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  private update(next: Partial<VoiceConversationSnapshot>): void {
    if (this.disposed) return;
    this.snapshot = { ...this.snapshot, ...next };
    for (const listener of this.listeners) listener(this.snapshot);
  }
}


function isNoSpeechError(caught: unknown): boolean {
  const raw = caught instanceof Error ? caught.message : String(caught);
  return /(?:no[ -]?speech|did not hear|nothing (?:was )?heard|no complete phrase|empty transcript|aborted without speech)/iu.test(raw);
}

function invokeOptionalPlaybackControl(
  service: unknown,
  action: "pause" | "resume",
): boolean {
  if (!service || typeof service !== "object") return false;
  const controls = service as OptionalPlaybackControls;
  const method = controls[action];
  if (typeof method !== "function") return false;
  try {
    const result = method.call(service);
    if (result instanceof Promise) void result.catch(() => undefined);
    return result !== false;
  } catch {
    return false;
  }
}

async function invokeOptionalPlaybackControlAsync(
  service: unknown,
  action: "pause" | "resume",
): Promise<boolean> {
  if (!service || typeof service !== "object") return false;
  const controls = service as OptionalPlaybackControls;
  const method = controls[action];
  if (typeof method !== "function") return false;
  try {
    const result = await method.call(service);
    return result !== false;
  } catch {
    return false;
  }
}

function multilingualResult(result: MultilingualRecognitionResult, fallbackLanguage: string): SpeechInputResult {
  return {
    text: result.text,
    rawText: result.rawText,
    language: canonicalLanguageTag(result.language, fallbackLanguage),
    confidence: result.confidence,
    engine: result.engine,
  };
}

function conciseSpeechError(caught: unknown): string {
  const raw = caught instanceof Error ? caught.message : String(caught);
  const lines = raw.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const useful = lines.find(line => !/^traceback/iu.test(line) && !/^file\s+/iu.test(line));
  return useful || "The speech service failed without a useful error message.";
}

function joinNotices(left: string | null | undefined, right: string | null | undefined): string | null {
  const parts = [left, right].filter((value): value is string => Boolean(value?.trim()));
  return parts.length > 0 ? parts.join(" ") : null;
}

function createSessionId(): string {
  try {
    return `session-${crypto.randomUUID()}`;
  } catch {
    return `session-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => window.setTimeout(resolve, milliseconds));
}
