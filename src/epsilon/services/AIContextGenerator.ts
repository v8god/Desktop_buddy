import type { AIExecuteRequest } from "../../ai/models/AIProviderTypes";
import type { AIProviderService } from "../../ai/services/AIProviderService";
import type { VoiceGenderHint } from "../../services/voice-manager/VoiceConversationTypes";
import {
  adaptLocalTextForRole,
  buildCompanionRoleSystemContext,
} from "../config/CompanionRoleCatalog";
import type {
  CompanionAnimationState,
  CompanionContextEvent,
  CompanionEmotion,
  CompanionPreferences,
  CompanionReaction,
  CompanionSpontaneousStyle,
  DesktopAwarenessSnapshot,
} from "../models/CompanionTypes";
import { sanitizeCompanionContext } from "./PrivacyContextSanitizer";
import type { RelationshipMemoryFact } from "./RelationshipMemoryAdapter";

export interface AIContextGenerator {
  available(): boolean;
  generate(
    event: CompanionContextEvent,
    awareness: DesktopAwarenessSnapshot,
    preferences: CompanionPreferences,
    memories: readonly RelationshipMemoryFact[],
    characterGender: VoiceGenderHint,
  ): Promise<CompanionReaction | null>;
  generateSpontaneous(
    event: CompanionContextEvent,
    awareness: DesktopAwarenessSnapshot,
    preferences: CompanionPreferences,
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

  async generateSpontaneous(): Promise<null> {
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
    return makeReaction(event, text, emotion, memories.length > 0 ? "memory" : "ai");
  }

  async generateSpontaneous(
    event: CompanionContextEvent,
    awareness: DesktopAwarenessSnapshot,
    preferences: CompanionPreferences,
    characterGender: VoiceGenderHint,
  ): Promise<CompanionReaction | null> {
    if (!preferences.spontaneousAIEnabled || !this.available()) return null;
    const request: AIExecuteRequest = {
      messages: [
        {
          role: "system",
          content: [
            "Create one genuinely spontaneous Desktop Buddy companion line.",
            "It does not need to mention the current window or task.",
            "Choose one suitable mood from: cheerful, joke, harmless-fact, caring, reflective, mildly-sarcastic, mildly-grumpy, affectionate, or quiet-sad.",
            "Return exactly two lines: MOOD: <mood> and COMMENT: <one sentence, at most 22 words>.",
            "For facts, use only common low-stakes timeless facts; never invent current news, health, legal, financial, or personal claims.",
            "Sarcasm and grumpiness must remain mild and never insult, shame, threaten, manipulate, or pressure the user.",
            "Affectionate wording must remain non-sexual, non-possessive, and non-exclusive.",
            "Do not mention monitoring, APIs, prompts, hidden context, or surveillance.",
            `Requested variety: ${preferences.spontaneousStyle}.`,
            styleInstruction(preferences),
            buildCompanionRoleSystemContext(preferences, characterGender),
          ].join(" "),
        },
        {
          role: "user",
          content: [
            `Local time: ${String(awareness.localHour).padStart(2, "0")}:${String(awareness.localMinute).padStart(2, "0")}.`,
            `Application category, only as optional background: ${awareness.applicationType}.`,
            "Generate a fresh line. It may ignore the application entirely.",
          ].join("\n"),
        },
      ],
      requiredCapabilities: ["text"],
      temperature: 0.95,
      maxOutputTokens: 90,
    };
    const result = await this.providers.execute(request);
    const parsed = parseSpontaneous(result.text, preferences);
    if (!parsed) return null;
    return makeReaction(event, parsed.text, parsed.emotion, "ai");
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
    ...makeReaction(
      event,
      (roleFormal ? `A relevant note: ${text.charAt(0).toLocaleLowerCase()}${text.slice(1)}` : text).slice(0, 220),
      playful ? "playful" : "caring",
      "memory",
    ),
  };
}

export function buildLocalSpontaneousReaction(
  event: CompanionContextEvent,
  preferences: CompanionPreferences,
  characterGender: VoiceGenderHint,
): CompanionReaction {
  const candidates = localSpontaneousCandidates(preferences.spontaneousStyle, preferences);
  const selected = seededChoice(event.id, candidates);
  return makeReaction(
    event,
    adaptLocalTextForRole(selected.text, preferences, characterGender),
    selected.emotion,
    "local",
  );
}

interface LocalSpontaneousCandidate {
  readonly text: string;
  readonly emotion: CompanionEmotion;
}

function localSpontaneousCandidates(
  style: CompanionSpontaneousStyle,
  preferences: CompanionPreferences,
): readonly LocalSpontaneousCandidate[] {
  const fun: readonly LocalSpontaneousCandidate[] = [
    { text: "Random thought: this desktop has probably witnessed more plot twists than most shows.", emotion: "playful" },
    { text: "I was going to be productive, but apparently supervising your tabs is a full-time job.", emotion: "sarcastic" },
    { text: "Tiny joke: the computer asked for a break, so Windows gave it another update.", emotion: "happy" },
    { text: "I’ll pretend that pile of open tabs is a carefully organized research system.", emotion: "sarcastic" },
  ];
  const facts: readonly LocalSpontaneousCandidate[] = [
    { text: "Tiny fact: octopuses have three hearts.", emotion: "playful" },
    { text: "Tiny fact: honey can remain edible for an extremely long time when sealed properly.", emotion: "neutral" },
    { text: "Tiny fact: a group of flamingos is called a flamboyance.", emotion: "happy" },
    { text: "Tiny fact: bananas are berries in botanical terms, while strawberries are not.", emotion: "playful" },
  ];
  const caring: readonly LocalSpontaneousCandidate[] = [
    { text: "No pressure—just checking that you’re doing okay.", emotion: "caring" },
    { text: "Small reminder: save your work before the dramatic part happens.", emotion: "caring" },
    { text: "You’ve got this. One manageable step at a time.", emotion: "affectionate" },
    { text: "I’m here, keeping you company from the corner without demanding attention.", emotion: "affectionate" },
  ];
  const roleDriven: readonly LocalSpontaneousCandidate[] = [
    { text: "Quick status check: everything looks calm for the moment.", emotion: "neutral" },
    { text: "A brief pause can make the next step much clearer.", emotion: "caring" },
    { text: "I’m observing the noble tradition of looking busy while thinking.", emotion: "playful" },
    { text: "Today feels a little quiet. Not necessarily a bad thing.", emotion: "sad" },
  ];
  if (style === "fun") return fun;
  if (style === "facts") return facts;
  if (style === "caring") return caring;
  if (style === "role-driven") return roleDriven;
  const weighted = [...fun, ...facts, ...caring, ...roleDriven];
  if (preferences.angerLevel >= 55) {
    weighted.push({ text: "I’m mildly offended by how confidently that task is refusing to finish.", emotion: "annoyed" });
  }
  return weighted;
}

function parseSpontaneous(
  raw: string,
  preferences: CompanionPreferences,
): { readonly text: string; readonly emotion: CompanionEmotion } | null {
  const cleaned = raw.replace(/```[\s\S]*?```/gu, " ").replace(/\r/gu, "").trim();
  const mood = cleaned.match(/(?:^|\n)\s*MOOD\s*:\s*([^\n]+)/iu)?.[1]?.trim() ?? "";
  const comment = cleaned.match(/(?:^|\n)\s*COMMENT\s*:\s*(.+)$/iu)?.[1] ?? cleaned;
  const text = sanitizeGeneratedText(comment);
  if (!text || /^NO_COMMENT[.!]?$/iu.test(text)) return null;
  return { text, emotion: emotionForSpontaneousMood(mood, preferences) };
}

function emotionForSpontaneousMood(mood: string, preferences: CompanionPreferences): CompanionEmotion {
  if (/sarcas/iu.test(mood)) return "sarcastic";
  if (/grump|annoy|anger/iu.test(mood)) return "annoyed";
  if (/sad|melanch|quiet/iu.test(mood)) return "sad";
  if (/affection|lov/iu.test(mood)) return "affectionate";
  if (/care|support/iu.test(mood)) return "caring";
  if (/joke|cheer|happy/iu.test(mood)) return "happy";
  if (/play/iu.test(mood)) return "playful";
  if (preferences.relationshipStyle === "playful" || preferences.teasingLevel >= 60) return "playful";
  if (preferences.relationshipStyle === "supportive" || preferences.caringLevel >= 60) return "caring";
  return "neutral";
}

function makeReaction(
  event: CompanionContextEvent,
  text: string,
  emotion: CompanionEmotion,
  source: CompanionReaction["source"],
): CompanionReaction {
  return {
    id: `reaction-${source}-${event.id}`,
    eventId: event.id,
    eventType: event.type,
    createdAtMs: Date.now(),
    delivery: "comment",
    text: text.slice(0, 220),
    emotion,
    stateId: stateForEmotion(emotion),
    expression: expressionForEmotion(emotion),
    voiceStyle: voiceStyleForEmotion(emotion),
    eyeMovement: emotion === "sarcastic" ? "side-glance" : emotion === "sad" ? "look-down" : "look-forward",
    headMovement: emotion === "annoyed" ? "small-tilt" : emotion === "sad" ? "gentle-drop" : "small-nod",
    source,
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
  switch (emotion) {
    case "happy": return "happy";
    case "playful": return "curious";
    case "caring":
    case "affectionate": return "soft_smile";
    case "sad": return "sleepy";
    case "annoyed":
    case "sarcastic":
    case "concerned": return "curious";
    case "proud": return "happy";
    case "tired": return "sleepy";
    case "neutral":
    default: return "idle_neutral";
  }
}

function expressionForEmotion(emotion: CompanionEmotion): string {
  switch (emotion) {
    case "playful":
    case "sarcastic": return "smirk";
    case "caring":
    case "affectionate": return "soft-smile";
    case "sad": return "sad";
    case "annoyed": return "annoyed";
    case "happy":
    case "proud": return "bright-smile";
    default: return "curious";
  }
}

function voiceStyleForEmotion(emotion: CompanionEmotion): string {
  switch (emotion) {
    case "sarcastic": return "dry-sarcastic";
    case "annoyed": return "mildly-grumpy";
    case "sad": return "soft-reflective";
    case "caring":
    case "affectionate": return "warm";
    case "happy":
    case "playful": return "light-playful";
    default: return "conversational";
  }
}

function seededChoice<T>(seed: string, values: readonly T[]): T {
  let hash = 0;
  for (const character of seed) hash = ((hash << 5) - hash + character.charCodeAt(0)) | 0;
  return values[Math.abs(hash) % values.length];
}
