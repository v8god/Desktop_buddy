import type { DesktopBuddyAnimationEngine } from "../../animation/runtime/DesktopBuddyAnimationEngine";
import type {
  CharacterReactionDirective,
  CharacterReactionMood,
  VoiceResponseEmotion,
} from "../../services/voice-manager/VoiceConversationTypes";
import type { CompanionEmotion, CompanionReaction } from "../models/CompanionTypes";

export const COMPANION_SPEECH_TTL_MS = 120_000;

export function emitCompanionAnimation(
  animationEngine: DesktopBuddyAnimationEngine,
  reaction: CompanionReaction,
): void {
  switch (reaction.eventType) {
    case "battery-low":
      animationEngine.emit("system:low-battery", {});
      return;
    case "notification-received":
      animationEngine.emit("notification:received", { label: "Companion notification reaction" });
      return;
    case "compile-finished":
      animationEngine.emit("character:celebrate", { source: "epsilon-companion" });
      return;
    case "laptop-unplugged":
      requestVisibleState(animationEngine, "curious", 74);
      return;
    case "wifi-disconnected":
      requestVisibleState(animationEngine, "surprised", 76);
      return;
    case "typing-long":
      requestVisibleState(animationEngine, "soft_smile", 72);
      return;
    case "ambient-animation":
      requestVisibleState(animationEngine, reaction.stateId, 68);
      return;
    case "screen-context":
      requestVisibleState(animationEngine, reaction.stateId, 71);
      return;
    case "spontaneous-comment":
      requestVisibleState(animationEngine, reaction.stateId, 69);
      return;
    case "download-completed":
    case "lunch-time":
      requestVisibleState(animationEngine, "happy", 70);
      return;
    default:
      requestVisibleState(animationEngine, reaction.stateId, 65);
  }
}

export function companionVoiceEmotion(emotion: CompanionEmotion): VoiceResponseEmotion {
  switch (emotion) {
    case "happy":
      return "happy";
    case "caring":
      return "loving";
    case "playful":
      return "happy";
    case "concerned":
      return "curious";
    case "tired":
      return "sleepy";
    case "proud":
      return "proud";
    case "sad":
      return "sad";
    case "annoyed":
      return "annoyed";
    case "sarcastic":
      return "sarcastic";
    case "affectionate":
      return "loving";
    case "neutral":
    default:
      return "neutral";
  }
}

export function companionReactionDirective(
  reaction: CompanionReaction,
): CharacterReactionDirective {
  return {
    mood: companionReactionMood(reaction.emotion),
    intensity: reaction.eventType === "compile-finished" ? 0.9 : 0.65,
    expressionId: null,
    motionStateId: reaction.stateId,
  };
}

function companionReactionMood(emotion: CompanionEmotion): CharacterReactionMood {
  switch (emotion) {
    case "happy":
      return "happy";
    case "caring":
      return "loving";
    case "playful":
      return "amused";
    case "concerned":
      return "curious";
    case "tired":
      return "sleepy";
    case "proud":
      return "proud";
    case "sad":
      return "sad";
    case "annoyed":
      return "annoyed";
    case "sarcastic":
      return "sarcastic";
    case "affectionate":
      return "loving";
    case "neutral":
    default:
      return "neutral";
  }
}

function requestVisibleState(
  animationEngine: DesktopBuddyAnimationEngine,
  stateId: string,
  priority: number,
): void {
  animationEngine.emit("character:state-requested", {
    stateId,
    source: "epsilon-companion",
    priority,
  });
}
