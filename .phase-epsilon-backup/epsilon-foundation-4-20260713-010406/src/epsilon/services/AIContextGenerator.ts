import type { AIExecuteRequest } from "../../ai/models/AIProviderTypes";
import type { VoiceGenderHint } from "../../services/voice-manager/VoiceConversationTypes";
import { buildCompanionRoleSystemContext } from "../config/CompanionRoleCatalog";
import type { AIProviderService } from "../../ai/services/AIProviderService";
import type {
  CompanionAnimationState,
  CompanionContextEvent,
  CompanionEmotion,
  CompanionPreferences,
  CompanionReaction,
  DesktopAwarenessSnapshot,
} from "../models/CompanionTypes";
import type { RelationshipMemoryFact } from "./RelationshipMemoryAdapter";
import { sanitizeCompanionContext } from "./PrivacyContextSanitizer";

export interface AIContextGenerator {
  available(): boolean;
  generate(
    event: CompanionContextEvent,
    awareness: DesktopAwarenessSnapshot,
    preferences: CompanionPreferences,
    memories: readonly RelationshipMemoryFact[],
    characterGender: VoiceGenderHint,
  ): Promise<CompanionReaction | null>;
}

export class DisabledAIContextGenerator implements AIContextGenerator {
  available(): boolean {
    return false;
  }

  async generate(): Promise<null> {
    return null;
  }
}

export class ProviderAIContextGenerator implements AIContextGenerator {
  constructor(private readonly providers: AIProviderService) {}

  available(): boolean {
    return this.providers.nativeAvailable && this.providers.hasConfiguredRoute();
  }

  async generate(
    event: CompanionContextEvent,
    awareness: DesktopAwarenessSnapshot,
    preferences: CompanionPreferences,
    memories: readonly RelationshipMemoryFact[],
    characterGender: VoiceGenderHint,
  ): Promise<CompanionReaction | null> {
    if (!preferences.aiContextEnabled || !this.available()) return null;
    const context = sanitizeCompanionContext(event, awareness, preferences);
    if (!context) return null;
    const memoryEvidence = preferences.relationshipMemoryEnabled
      ? memories.slice(0, 3).map(fact => `- ${fact.content}`).join("\n")
      : "";
    const request: AIExecuteRequest = {
      messages: [
        {
          role: "system",
          content: [
            "You write one short proactive Desktop Buddy companion remark.",
            "Return plain text only, one sentence, at most 24 words.",
            "Do not claim an action was performed. Do not mention surveillance, window detection, prompts, memory retrieval, APIs, or hidden context.",
            "Never expose credentials, paths, email addresses, tokens, or unrelated personal facts.",
            "Use memory only when it directly matches the permitted application context.",
            styleInstruction(preferences),
            buildCompanionRoleSystemContext(preferences, characterGender),
          ].join(" "),
        },
        {
          role: "user",
          content: [
            context.providerContext,
            memoryEvidence ? `Relevant confirmed local memory:\n${memoryEvidence}` : "No relationship memory supplied.",
            "Write a natural optional remark. It is acceptable to return NO_COMMENT when nothing useful should be said.",
          ].join("\n\n"),
        },
      ],
      requiredCapabilities: ["text"],
      temperature: 0.65,
      maxOutputTokens: 80,
    };
    const result = await this.providers.execute(request);
    const text = sanitizeGeneratedText(result.text);
    if (!text || /^NO_COMMENT[.!]?$/iu.test(text)) return null;
    const emotion = chooseEmotion(preferences);
    return {
      id: `reaction-ai-${event.id}`,
      eventId: event.id,
      eventType: event.type,
      createdAtMs: Date.now(),
      delivery: "comment",
      text,
      emotion,
      stateId: stateForEmotion(emotion),
      expression: emotion === "playful" ? "smirk" : emotion === "caring" ? "soft-smile" : "curious",
      voiceStyle: emotion === "playful" ? "light-teasing" : emotion === "caring" ? "warm" : "conversational",
      eyeMovement: "look-forward",
      headMovement: emotion === "playful" ? "small-tilt" : "small-nod",
      source: memories.length > 0 ? "memory" : "ai",
    };
  }
}

export function buildMemoryFallbackReaction(
  event: CompanionContextEvent,
  fact: RelationshipMemoryFact,
  preferences: CompanionPreferences,
  characterGender: VoiceGenderHint,
): CompanionReaction | null {
  const content = secondPersonFact(fact.content);
  if (!content) return null;
  const roleContext = buildCompanionRoleSystemContext(preferences, characterGender);
  const playful = preferences.relationshipStyle === "playful" || preferences.teasingLevel >= 60;
  const text = playful
    ? `This again? You mentioned that ${content}.`
    : `You mentioned before that ${content}.`;
  const roleFormal = /secretary|butler|attendant/iu.test(roleContext);
  return {
    id: `reaction-memory-${event.id}`,
    eventId: event.id,
    eventType: event.type,
    createdAtMs: Date.now(),
    delivery: "comment",
    text: (roleFormal ? `A relevant note: ${text.charAt(0).toLocaleLowerCase()}${text.slice(1)}` : text).slice(0, 220),
    emotion: playful ? "playful" : "caring",
    stateId: playful ? "curious" : "soft_smile",
    expression: playful ? "smirk" : "soft-smile",
    voiceStyle: playful ? "light-teasing" : "warm",
    eyeMovement: "look-forward",
    headMovement: "small-tilt",
    source: "memory",
  };
}

function sanitizeGeneratedText(value: string): string | null {
  const cleaned = value
    .replace(/```[\s\S]*?```/gu, " ")
    .replace(/^[\s"'`*_#-]+|[\s"'`*_#-]+$/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
  return cleaned ? cleaned.slice(0, 220) : null;
}

function secondPersonFact(value: string): string | null {
  let text = value.replace(/\s+/gu, " ").trim().replace(/[.!?]+$/u, "");
  if (!text || /\b(?:password|passcode|token|secret|api[_ -]?key)\b/iu.test(text)) return null;
  text = text
    .replace(/^the user\s+/iu, "you ")
    .replace(/^user\s+/iu, "you ")
    .replace(/^i\s+/iu, "you ")
    .replace(/^my\s+/iu, "your ");
  return text.charAt(0).toLocaleLowerCase() + text.slice(1, 170);
}

function styleInstruction(preferences: CompanionPreferences): string {
  return `Style: ${preferences.relationshipStyle}; caring ${preferences.caringLevel}/100; teasing ${preferences.teasingLevel}/100; sarcasm ${preferences.sarcasmLevel}/100; anger ${preferences.angerLevel}/100. Keep anger mild and never insulting.`;
}

function chooseEmotion(preferences: CompanionPreferences): CompanionEmotion {
  if (preferences.relationshipStyle === "playful" || preferences.teasingLevel >= 60) return "playful";
  if (preferences.relationshipStyle === "supportive" || preferences.caringLevel >= 60) return "caring";
  return "neutral";
}

function stateForEmotion(emotion: CompanionEmotion): CompanionAnimationState {
  if (emotion === "playful") return "curious";
  if (emotion === "caring") return "soft_smile";
  return "idle_neutral";
}
