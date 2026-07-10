import type {
  CharacterReactionMood,
  VoiceAgentRequest,
  VoiceAgentResponse,
  VoiceResponseEmotion,
} from "../../services/voice-manager/VoiceConversationTypes";

interface ExpressionPreset {
  readonly mood: CharacterReactionMood;
  readonly expressionId: string;
  readonly motionStateId: string;
  readonly emotion: VoiceResponseEmotion;
  readonly response: string;
  readonly aliases: readonly string[];
}

const EXPRESSIONS: readonly ExpressionPreset[] = [
  { mood: "happy", expressionId: "happy", motionStateId: "happy", emotion: "happy", response: "There. Happy enough for you?", aliases: ["happy", "smile", "smiling"] },
  { mood: "amused", expressionId: "closed_eye_smile", motionStateId: "happy", emotion: "happy", response: "Fine. You get one laugh. Do not become too proud of yourself.", aliases: ["laugh", "amused", "giggle"] },
  { mood: "loving", expressionId: "soft_smile", motionStateId: "happy", emotion: "loving", response: "Hmph. A softer expression, just this once.", aliases: ["loving", "affectionate", "soft smile"] },
  { mood: "angry", expressionId: "angry", motionStateId: "angry", emotion: "focused", response: "There. Angry. Satisfied now?", aliases: ["angry", "anger", "mad", "furious"] },
  { mood: "annoyed", expressionId: "annoyed", motionStateId: "annoyed", emotion: "focused", response: "Tch. This is the annoyed expression you asked for.", aliases: ["annoyed", "irritated"] },
  { mood: "disgusted", expressionId: "disgusted", motionStateId: "disgusted", emotion: "focused", response: "Ugh. That should look sufficiently disgusted.", aliases: ["disgusted", "disgust"] },
  { mood: "sad", expressionId: "sad", motionStateId: "sad", emotion: "sad", response: "All right. A sad expression.", aliases: ["sad", "upset", "unhappy"] },
  { mood: "scared", expressionId: "surprised", motionStateId: "surprised", emotion: "surprised", response: "That is as frightened as I am willing to look on command.", aliases: ["scared", "afraid", "frightened"] },
  { mood: "surprised", expressionId: "surprised", motionStateId: "surprised", emotion: "surprised", response: "Oh? There is your surprised expression.", aliases: ["surprised", "shocked"] },
  { mood: "embarrassed", expressionId: "embarrassed", motionStateId: "embarrassed", emotion: "surprised", response: "D-do not stare. You asked for this expression.", aliases: ["embarrassed", "shy", "blushing", "blush"] },
  { mood: "proud", expressionId: "proud", motionStateId: "proud", emotion: "proud", response: "Naturally. Looking proud is hardly difficult for me.", aliases: ["proud", "confident", "smug"] },
  { mood: "sleepy", expressionId: "sleepy", motionStateId: "sleepy", emotion: "sleepy", response: "Mm. Sleepy enough?", aliases: ["sleepy", "tired", "drowsy"] },
  { mood: "curious", expressionId: "curious", motionStateId: "curious", emotion: "curious", response: "Interesting. There is your curious look.", aliases: ["curious", "questioning"] },
  { mood: "sarcastic", expressionId: "annoyed", motionStateId: "annoyed", emotion: "focused", response: "Oh, absolutely. What a profoundly difficult request that was.", aliases: ["sarcastic", "sarcasm"] },
  { mood: "condescending", expressionId: "proud", motionStateId: "proud", emotion: "proud", response: "Very well. I will try not to make the superiority too overwhelming.", aliases: ["condescending", "patronizing", "patronising"] },
  { mood: "neutral", expressionId: "idle_neutral", motionStateId: "idle_neutral", emotion: "neutral", response: "Back to neutral.", aliases: ["neutral", "normal expression", "reset expression"] },
];

export function respondToExpressionCommand(request: VoiceAgentRequest): VoiceAgentResponse | null {
  const normalized = normalize(request.text);
  if (!isExpressionCommand(normalized)) return null;
  const preset = EXPRESSIONS.find(item => item.aliases.some(alias => containsPhrase(normalized, normalize(alias))));
  if (!preset) return null;

  return {
    text: preset.response,
    source: "local-character-expression-command",
    emotion: preset.emotion,
    reaction: {
      mood: preset.mood,
      intensity: preset.mood === "neutral" ? 0 : 0.58,
      expressionId: preset.expressionId,
      motionStateId: preset.motionStateId,
    },
  };
}

function isExpressionCommand(normalized: string): boolean {
  return /^(?:please\s+)?(?:show|make|do|give me|can you show|could you show|act|look|be|switch to|change to|set)\b/iu.test(normalized)
    || /^(?:please\s+)?(?:smile|laugh|giggle|blush)$/iu.test(normalized);
}

function containsPhrase(haystack: string, needle: string): boolean {
  return (` ${haystack} `).includes(` ${needle} `);
}

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
}
