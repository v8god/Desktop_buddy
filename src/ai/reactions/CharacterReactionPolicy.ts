import type {
  CharacterReactionDirective,
  CharacterReactionMood,
  VoiceConversationOptions,
  VoiceResponseEmotion,
} from "../../services/voice-manager/VoiceConversationTypes";

export interface ReactionStateResolution {
  readonly stateId: string;
  readonly mood: CharacterReactionMood;
  readonly intensity: number;
  readonly cooldownMs: number;
  readonly strong: boolean;
}

const APPROVED_STATE_IDS = new Set([
  "idle_neutral",
  "happy",
  "soft_smile",
  "closed_eye_smile",
  "curious",
  "thinking",
  "focused",
  "annoyed",
  "angry",
  "disgusted",
  "sad",
  "surprised",
  "embarrassed",
  "proud",
  "sleepy",
]);

const MOOD_DEFAULT_STATE: Readonly<Record<CharacterReactionMood, string>> = {
  neutral: "idle_neutral",
  happy: "happy",
  amused: "closed_eye_smile",
  loving: "soft_smile",
  curious: "curious",
  confused: "thinking",
  annoyed: "annoyed",
  angry: "angry",
  disgusted: "disgusted",
  sarcastic: "annoyed",
  condescending: "proud",
  sad: "sad",
  scared: "surprised",
  surprised: "surprised",
  embarrassed: "embarrassed",
  proud: "proud",
  sleepy: "sleepy",
  focused: "focused",
};

/**
 * Convert the AI's validated reaction request into one high-level state that
 * the existing animation engine is allowed to play. Celebration is purposely
 * absent: ordinary conversation replies must never trigger the completion
 * bounce/jump used for monitored external work.
 */
export function resolveCharacterReactionState(
  reaction: CharacterReactionDirective | null | undefined,
): ReactionStateResolution | null {
  if (!reaction) return null;
  const intensity = clamp(reaction.intensity, 0, 1);
  const requested = reaction.motionStateId || reaction.expressionId || MOOD_DEFAULT_STATE[reaction.mood];
  const stateId = APPROVED_STATE_IDS.has(requested)
    ? requested
    : MOOD_DEFAULT_STATE[reaction.mood];
  if (!stateId || stateId === "idle_neutral") return null;

  const strong = intensity >= 0.72 || ["angry", "scared", "sad", "disgusted"].includes(reaction.mood);
  return {
    stateId,
    mood: reaction.mood,
    intensity,
    cooldownMs: strong ? 4_500 : 1_750,
    strong,
  };
}

/**
 * Edge, Piper, gTTS, custom voices, and the browser voice all consume the same
 * rate/pitch options. The AI chooses a mood, while this local policy owns the
 * actual numeric modulation so a provider cannot request extreme audio.
 */
export function applyReactionVoiceProsody(
  options: VoiceConversationOptions,
  reaction: CharacterReactionDirective | null | undefined,
  fallbackEmotion: VoiceResponseEmotion,
): VoiceConversationOptions {
  const mood = reaction?.mood ?? moodFromVoiceEmotion(fallbackEmotion);
  const intensity = clamp(reaction?.intensity ?? 0.35, 0, 1);
  const profile = PROSODY[mood] ?? PROSODY.neutral;
  const scaledRate = 1 + (profile.rateMultiplier - 1) * Math.max(0.25, intensity);
  const scaledPitch = 1 + (profile.pitchMultiplier - 1) * Math.max(0.25, intensity);

  return {
    ...options,
    rate: clamp(options.rate * scaledRate, 0.72, 1.34),
    pitch: clamp(options.pitch * scaledPitch, 0.78, 1.22),
  };
}

const PROSODY: Readonly<Record<CharacterReactionMood, {
  readonly rateMultiplier: number;
  readonly pitchMultiplier: number;
}>> = {
  neutral: { rateMultiplier: 1, pitchMultiplier: 1 },
  happy: { rateMultiplier: 1.035, pitchMultiplier: 1.025 },
  amused: { rateMultiplier: 1.02, pitchMultiplier: 1.035 },
  loving: { rateMultiplier: 0.96, pitchMultiplier: 1.015 },
  curious: { rateMultiplier: 0.99, pitchMultiplier: 1.025 },
  confused: { rateMultiplier: 0.92, pitchMultiplier: 1.01 },
  annoyed: { rateMultiplier: 1.03, pitchMultiplier: 1.02 },
  angry: { rateMultiplier: 1.12, pitchMultiplier: 1.09 },
  disgusted: { rateMultiplier: 0.92, pitchMultiplier: 0.97 },
  sarcastic: { rateMultiplier: 0.90, pitchMultiplier: 0.985 },
  condescending: { rateMultiplier: 0.88, pitchMultiplier: 0.965 },
  sad: { rateMultiplier: 0.84, pitchMultiplier: 0.91 },
  scared: { rateMultiplier: 1.10, pitchMultiplier: 1.10 },
  surprised: { rateMultiplier: 1.08, pitchMultiplier: 1.075 },
  embarrassed: { rateMultiplier: 1.025, pitchMultiplier: 1.045 },
  proud: { rateMultiplier: 0.94, pitchMultiplier: 0.985 },
  sleepy: { rateMultiplier: 0.78, pitchMultiplier: 0.90 },
  focused: { rateMultiplier: 0.96, pitchMultiplier: 0.99 },
};

function moodFromVoiceEmotion(emotion: VoiceResponseEmotion): CharacterReactionMood {
  switch (emotion) {
    case "happy": return "happy";
    case "loving": return "loving";
    case "curious": return "curious";
    case "confused": return "confused";
    case "sad": return "sad";
    case "sleepy": return "sleepy";
    case "surprised": return "surprised";
    case "focused": return "focused";
    case "proud": return "proud";
    default: return "neutral";
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
