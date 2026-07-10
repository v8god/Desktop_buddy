import { invoke } from "@tauri-apps/api/core";
import { resolveEdgeVoice } from "./EdgeVoiceResolver";
import { splitSpeechByLanguage } from "./LanguageIntentResolver";
import type {
  EdgeVoiceDescriptor,
  VoiceConversationOptions,
} from "./VoiceConversationTypes";
import { prepareNaturalSpeechText } from "./SpeechTextSanitizer";

interface EdgeTtsSynthesisResult {
  readonly audioBase64: string;
  readonly mimeType: string;
  readonly voiceUsed: string;
  readonly attemptCount: number;
  readonly warning: string | null;
}

export interface EdgeSpeechOutcome {
  readonly notices: readonly string[];
  readonly voicesUsed: readonly string[];
}

export class EdgeTtsSynthesisService {
  private audio: HTMLAudioElement | null = null;
  private animationFrame: number | null = null;
  private currentOnLevel: ((level: number) => void) | null = null;
  private settleCurrentAudio: (() => void) | null = null;
  private runId = 0;
  private activeRunId: number | null = null;
  private pauseRequested = false;

  async listVoices(): Promise<readonly EdgeVoiceDescriptor[]> {
    if (!nativeAvailable()) return [];
    const voices = await invoke<EdgeVoiceDescriptor[]>("edge_tts_list_voices");
    return [...voices].sort((left, right) =>
      left.language.localeCompare(right.language) || left.label.localeCompare(right.label),
    );
  }

  async speak(
    text: string,
    selectedVoiceId: string | null,
    voices: readonly EdgeVoiceDescriptor[],
    options: VoiceConversationOptions,
    onLevel: (level: number) => void,
  ): Promise<EdgeSpeechOutcome> {
    if (!nativeAvailable()) throw new Error("Edge TTS is available only in the Tauri desktop build.");

    // End the previous run first. A unique run id prevents a late Rust/Python
    // synthesis result from starting audio after the user has pressed Stop,
    // Pause, or Mute.
    this.cancel();
    const runId = this.runId;
    this.activeRunId = runId;
    this.pauseRequested = false;

    const prepared = prepareNaturalSpeechText(text);
    if (!prepared) {
      this.activeRunId = null;
      return { notices: [], voicesUsed: [] };
    }

    const segments = splitSpeechByLanguage(prepared, options.replyLanguage || options.language);
    const notices = new Set<string>();
    const voicesUsed = new Set<string>();

    try {
      for (const segment of segments) {
        if (!this.isRunActive(runId)) break;
        const resolution = resolveEdgeVoice(
          voices,
          segment.language,
          options.preferredGender,
          selectedVoiceId,
          options.edgeVoiceByLanguage,
          segment.mixed,
        );
        if (!resolution) {
          throw new Error(`No Edge neural voice is available for ${segment.language}.`);
        }

        for (const chunk of splitForSpeech(segment.text, 760)) {
          if (!this.isRunActive(runId)) break;
          const result = await invoke<EdgeTtsSynthesisResult>("edge_tts_synthesize", {
            input: {
              text: chunk,
              voiceId: resolution.selectedVoiceId,
              fallbackVoiceIds: resolution.fallbackVoiceIds,
              ratePercent: Math.round((options.rate - 1) * 100),
              pitchHz: Math.round((options.pitch - 1) * 24),
            },
          });

          // invoke() cannot be forcibly cancelled. Check again after it returns
          // so a stopped request cannot begin playback or trigger TTS fallback.
          if (!this.isRunActive(runId)) break;
          voicesUsed.add(result.voiceUsed);
          if (result.warning) notices.add(result.warning);
          await this.playAudio(result, onLevel, runId);
        }
      }
    } finally {
      if (this.activeRunId === runId) {
        this.activeRunId = null;
        this.pauseRequested = false;
        this.currentOnLevel?.(0);
        this.currentOnLevel = null;
      }
    }

    return { notices: [...notices], voicesUsed: [...voicesUsed] };
  }

  pause(): boolean {
    if (this.activeRunId === null) return false;
    this.pauseRequested = true;
    const audio = this.audio;
    if (audio && !audio.ended && !audio.paused) audio.pause();
    if (this.animationFrame !== null) cancelAnimationFrame(this.animationFrame);
    this.animationFrame = null;
    this.currentOnLevel?.(0);

    // Returning true while synthesis is still pending is intentional. The
    // generated clip will remain paused before its first play() call.
    return true;
  }

  async resume(): Promise<boolean> {
    if (this.activeRunId === null) return false;
    this.pauseRequested = false;
    const audio = this.audio;

    // Synthesis may still be running in Rust/Python. It will start when ready.
    if (!audio) return true;
    if (audio.ended) return false;
    if (!audio.paused) return true;

    try {
      await audio.play();
      if (this.currentOnLevel) this.startPulse(audio, this.currentOnLevel);
      return true;
    } catch {
      return false;
    }
  }

  cancel(): void {
    this.runId += 1;
    this.activeRunId = null;
    this.pauseRequested = false;
    if (this.animationFrame !== null) cancelAnimationFrame(this.animationFrame);
    this.animationFrame = null;
    this.currentOnLevel?.(0);
    this.currentOnLevel = null;

    // Resolve the playback wait as a user cancellation, not as an audio error.
    // Otherwise the controller may interpret Stop/Mute as an Edge failure and
    // incorrectly start gTTS or a Windows fallback voice.
    const settle = this.settleCurrentAudio;
    this.settleCurrentAudio = null;
    settle?.();

    const audio = this.audio;
    this.audio = null;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
  }

  private isRunActive(runId: number): boolean {
    return this.activeRunId === runId && this.runId === runId;
  }

  private async playAudio(
    result: EdgeTtsSynthesisResult,
    onLevel: (level: number) => void,
    runId: number,
  ): Promise<void> {
    if (!this.isRunActive(runId)) return;
    const audio = new Audio(`data:${result.mimeType};base64,${result.audioBase64}`);
    this.audio = audio;
    this.currentOnLevel = onLevel;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        if (this.animationFrame !== null) cancelAnimationFrame(this.animationFrame);
        this.animationFrame = null;
        if (this.currentOnLevel === onLevel) this.currentOnLevel = null;
        if (this.settleCurrentAudio === cancelWait) this.settleCurrentAudio = null;
        audio.onended = null;
        audio.onerror = null;
        onLevel(0);
        if (error) reject(error);
        else resolve();
      };
      const cancelWait = () => finish();
      this.settleCurrentAudio = cancelWait;

      audio.onended = () => finish();
      audio.onerror = () => {
        if (!this.isRunActive(runId)) finish();
        else finish(new Error("Edge TTS generated audio could not be played."));
      };

      if (this.pauseRequested) return;
      void audio.play().then(() => {
        if (this.isRunActive(runId) && !this.pauseRequested) this.startPulse(audio, onLevel);
      }).catch(error => {
        if (!this.isRunActive(runId)) finish();
        else finish(error instanceof Error ? error : new Error(String(error)));
      });
    });

    if (this.audio === audio) this.audio = null;
  }

  private startPulse(audio: HTMLAudioElement, onLevel: (level: number) => void): void {
    if (this.animationFrame !== null) cancelAnimationFrame(this.animationFrame);
    const animate = () => {
      if (this.audio !== audio || audio.paused || audio.ended) return;
      const pulse = 0.34 + Math.abs(Math.sin(performance.now() / 125)) * 0.34;
      onLevel(pulse);
      this.animationFrame = requestAnimationFrame(animate);
    };
    animate();
  }
}

function splitForSpeech(text: string, maximumCharacters: number): readonly string[] {
  const sentences = text.match(/[^.!?।！？]+[.!?।！？]?/gu) ?? [text];
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    const next = current ? `${current} ${sentence.trim()}` : sentence.trim();
    if (next.length <= maximumCharacters) {
      current = next;
      continue;
    }
    if (current) chunks.push(current);
    if (sentence.length <= maximumCharacters) {
      current = sentence.trim();
      continue;
    }
    const words = sentence.trim().split(/\s+/u);
    current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length > maximumCharacters && current) {
        chunks.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function nativeAvailable(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}
