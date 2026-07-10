import { invoke } from "@tauri-apps/api/core";
import type { WhisperModelSize } from "./VoiceConversationTypes";

export interface MultilingualRecognitionResult {
  readonly text: string;
  readonly rawText: string;
  readonly language: string;
  readonly confidence: number;
  readonly engine: "local-whisper";
}

export interface MultilingualRecognitionSession {
  readonly result: Promise<MultilingualRecognitionResult>;
  stop(): void;
  abort(): void;
}

interface WhisperTranscriptionResult {
  readonly text: string;
  readonly language: string;
  readonly languageProbability: number;
  readonly model: string;
}

/**
 * Optional local multilingual input. It records one utterance in WebView2 and
 * passes the audio to the Tauri backend, which invokes the project's isolated
 * Python environment. No microphone audio is sent to an AI provider.
 */
export class MultilingualSpeechRecognitionService {
  get available(): boolean {
    return nativeAvailable()
      && typeof navigator !== "undefined"
      && Boolean(navigator.mediaDevices?.getUserMedia)
      && typeof MediaRecorder !== "undefined";
  }

  async start(
    model: WhisperModelSize,
    onLevel?: (level: number) => void,
  ): Promise<MultilingualRecognitionSession> {
    if (!this.available) {
      throw new Error("Automatic multilingual recognition requires the Tauri desktop build and MediaRecorder support.");
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    const mimeType = selectMimeType();
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    const chunks: BlobPart[] = [];
    const levelMonitor = onLevel ? createLevelMonitor(stream, onLevel) : null;
    let settled = false;
    let aborted = false;
    let resolveResult!: (value: MultilingualRecognitionResult) => void;
    let rejectResult!: (reason: Error) => void;
    const result = new Promise<MultilingualRecognitionResult>((resolve, reject) => {
      resolveResult = resolve;
      rejectResult = reject;
    });

    const stopTracks = () => {
      levelMonitor?.stop();
      for (const track of stream.getTracks()) track.stop();
    };
    const rejectOnce = (error: Error) => {
      if (settled) return;
      settled = true;
      stopTracks();
      rejectResult(error);
    };

    recorder.ondataavailable = event => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onerror = event => {
      const detail = "error" in event && event.error instanceof Error
        ? event.error.message
        : "The multilingual microphone recorder failed.";
      rejectOnce(new Error(detail));
    };
    recorder.onstop = () => {
      stopTracks();
      if (aborted || settled) return;
      void (async () => {
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" });
          if (blob.size < 256) throw new Error("The multilingual recorder did not capture enough audio.");
          const audioBase64 = await blobToBase64(blob);
          const transcription = await invoke<WhisperTranscriptionResult>("whisper_transcribe_audio", {
            input: {
              audioBase64,
              mimeType: blob.type || "audio/webm",
              model,
            },
          });
          const text = transcription.text.trim();
          if (!text) throw new Error("The local multilingual recognizer did not detect a complete phrase.");
          if (settled) return;
          settled = true;
          resolveResult({
            text,
            rawText: text,
            language: transcription.language || "und",
            confidence: clamp(transcription.languageProbability, 0, 1),
            engine: "local-whisper",
          });
        } catch (caught) {
          rejectOnce(toConciseError(caught));
        }
      })();
    };

    recorder.start(250);

    return {
      result,
      stop: () => {
        if (settled || recorder.state === "inactive") return;
        recorder.stop();
      },
      abort: () => {
        if (settled) return;
        aborted = true;
        if (recorder.state !== "inactive") recorder.stop();
        rejectOnce(new Error("Multilingual recognition was cancelled."));
      },
    };
  }
}


interface LevelMonitor {
  stop(): void;
}

function createLevelMonitor(stream: MediaStream, onLevel: (level: number) => void): LevelMonitor | null {
  const AudioContextClass = window.AudioContext
    ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return null;
  const context = new AudioContextClass();
  void context.resume().catch(() => undefined);
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.72;
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  let frame: number | null = null;
  let stopped = false;

  const update = () => {
    if (stopped) return;
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) sum += sample * sample;
    onLevel(Math.min(1, Math.sqrt(sum / samples.length) * 4.2));
    frame = requestAnimationFrame(update);
  };
  update();

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      if (frame !== null) cancelAnimationFrame(frame);
      try { source.disconnect(); } catch { /* already disconnected */ }
      try { analyser.disconnect(); } catch { /* already disconnected */ }
      void context.close().catch(() => undefined);
      onLevel(0);
    },
  };
}

function selectMimeType(): string {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find(candidate => MediaRecorder.isTypeSupported(candidate)) ?? "";
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < buffer.length; offset += chunkSize) {
    binary += String.fromCharCode(...buffer.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function toConciseError(caught: unknown): Error {
  const raw = caught instanceof Error ? caught.message : String(caught);
  const firstUseful = raw
    .split(/\r?\n/u)
    .map(line => line.trim())
    .find(line => line && !/^traceback|^file\s+/iu.test(line));
  return new Error(firstUseful || "Local multilingual recognition failed.");
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Number.isFinite(value) ? Math.max(minimum, Math.min(maximum, value)) : 0;
}

function nativeAvailable(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}
