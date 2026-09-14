import type { VoiceGenderHint } from "../../services/voice-manager/VoiceConversationTypes";
import { adaptLocalTextForRole } from "../config/CompanionRoleCatalog";
import type {
  CompanionAnimationState,
  CompanionContextEvent,
  CompanionPreferences,
  CompanionReaction,
} from "../models/CompanionTypes";

export class LocalEventLibrary {
  willSpeak(event: CompanionContextEvent, preferences: CompanionPreferences): boolean {
    if (event.type === "ambient-animation" || event.type === "notification-received") return false;
    if (event.type === "long-idle" && preferences.conversationFrequency === "quiet") return false;
    return true;
  }

  resolve(
    event: CompanionContextEvent,
    preferences: CompanionPreferences,
    characterGender: VoiceGenderHint,
  ): CompanionReaction | null {
    const playful = preferences.relationshipStyle === "playful" || preferences.teasingLevel >= 55;
    const caring = preferences.relationshipStyle === "supportive" || preferences.caringLevel >= 55;
    const direct = preferences.relationshipStyle === "direct";
    const roleText = (value: string) => adaptLocalTextForRole(value, preferences, characterGender);
    const base = {
      id: `reaction-${event.id}`,
      eventId: event.id,
      eventType: event.type,
      createdAtMs: event.occurredAtMs,
      source: "local" as const,
    };

    switch (event.type) {
      case "battery-low": {
        const percentage = Number(event.metadata?.percentage ?? 15);
        return {
          ...base,
          delivery: "comment",
          text: roleText(direct
            ? `Battery is at ${percentage}%. Connect the charger.`
            : `Battery is down to ${percentage}%. Charger time.`),
          emotion: "concerned",
          stateId: "low_battery",
          expression: "concerned",
          voiceStyle: "clear-caring",
          eyeMovement: "glance-down",
          headMovement: "small-tilt",
        };
      }
      case "laptop-unplugged":
        return {
          ...base,
          delivery: "comment",
          text: roleText(playful ? "Unplugged and going mobile? Bold choice." : "The laptop was unplugged."),
          emotion: playful ? "playful" : "neutral",
          stateId: "curious",
          expression: playful ? "smirk" : "curious",
          voiceStyle: playful ? "light-teasing" : "informative",
          eyeMovement: "side-glance",
          headMovement: "small-tilt",
        };
      case "wifi-disconnected":
        return {
          ...base,
          delivery: "comment",
          text: roleText("Wi-Fi disconnected. I’ll keep the local features available."),
          emotion: "concerned",
          stateId: "surprised",
          expression: "concerned",
          voiceStyle: "calm-informative",
          eyeMovement: "look-up",
          headMovement: "small-tilt",
        };
      case "long-idle":
        return {
          ...base,
          delivery: this.willSpeak(event, preferences) ? "comment" : "silent",
          text: this.willSpeak(event, preferences)
            ? roleText(caring
              ? "You’ve been away for a while. I’ll stay quiet until you’re back."
              : "Still there?")
            : null,
          emotion: "tired",
          stateId: "sleepy",
          expression: "sleepy",
          voiceStyle: "soft",
          eyeMovement: "slow-blink",
          headMovement: "gentle-drop",
        };
      case "typing-long":
        return {
          ...base,
          delivery: caring ? "comment" : "silent",
          text: caring ? roleText("You’ve been typing for a long time. A quick stretch might help.") : null,
          emotion: "caring",
          stateId: "soft_smile",
          expression: "soft-smile",
          voiceStyle: "gentle",
          eyeMovement: "watch-hands",
          headMovement: "small-nod",
        };
      case "midnight":
        return {
          ...base,
          delivery: "comment",
          text: roleText(caring
            ? "It’s midnight. Don’t forget to rest when you reach a stopping point."
            : "Midnight already."),
          emotion: "caring",
          stateId: "sleepy",
          expression: "sleepy-smile",
          voiceStyle: "quiet",
          eyeMovement: "slow-blink",
          headMovement: "gentle-tilt",
        };
      case "lunch-time":
        return {
          ...base,
          delivery: "comment",
          text: roleText(caring ? "Lunch-time check: have you eaten yet?" : "It’s lunch time."),
          emotion: "caring",
          stateId: "happy",
          expression: "smile",
          voiceStyle: "warm",
          eyeMovement: "look-forward",
          headMovement: "small-nod",
        };
      case "compile-finished":
        return {
          ...base,
          delivery: "comment",
          text: roleText(playful ? "Build finished. See? The computer survived." : "The build finished."),
          emotion: "proud",
          stateId: "celebrate",
          expression: "bright-smile",
          voiceStyle: "upbeat",
          eyeMovement: "bright-focus",
          headMovement: "happy-nod",
        };
      case "download-completed":
        return {
          ...base,
          delivery: "comment",
          text: roleText("The download completed."),
          emotion: "happy",
          stateId: "happy",
          expression: "smile",
          voiceStyle: "informative",
          eyeMovement: "look-forward",
          headMovement: "small-nod",
        };
      case "notification-received":
        return {
          ...base,
          delivery: "silent",
          text: null,
          emotion: "neutral",
          stateId: "notification",
          expression: "attentive",
          voiceStyle: "silent",
          eyeMovement: "glance-up",
          headMovement: "small-tilt",
        };
      case "ambient-animation":
        return {
          ...base,
          delivery: "silent",
          text: null,
          emotion: "neutral",
          stateId: seededChoice<CompanionAnimationState>(event.id, [
            "soft_smile",
            "curious",
            "closed_eye_smile",
            "happy",
          ]),
          expression: "ambient",
          voiceStyle: "silent",
          eyeMovement: seededChoice(event.id + "eye", ["watch-cursor", "slow-blink", "side-glance"] as const),
          headMovement: seededChoice(event.id + "head", ["small-tilt", "small-nod", "still"] as const),
        };
      case "application-context":
        return null;
      default:
        return null;
    }
  }
}

function seededChoice<T>(seed: string, values: readonly T[]): T {
  let hash = 0;
  for (const character of seed) hash = ((hash << 5) - hash + character.charCodeAt(0)) | 0;
  return values[Math.abs(hash) % values.length];
}
