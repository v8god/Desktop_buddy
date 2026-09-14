import type { AIExecuteRequest } from "../../ai/models/AIProviderTypes";
import type { AIProviderService } from "../../ai/services/AIProviderService";
import type { VoiceGenderHint } from "../../services/voice-manager/VoiceConversationTypes";
import { buildCompanionRoleSystemContext } from "../config/CompanionRoleCatalog";
import type {
  CompanionAnimationState,
  CompanionEmotion,
  CompanionPreferences,
} from "../models/CompanionTypes";

export interface ScreenContextAnalysisInput {
  readonly application: string;
  readonly applicationType: string;
  readonly windowTitle: string | null;
  readonly accessibleText: string | null;
  readonly localSummary: string;
  readonly imagePngBase64: string | null;
}

export interface ScreenContextAnalysis {
  readonly summary: string;
  readonly comment: string | null;
  readonly emotion: CompanionEmotion;
  readonly stateId: CompanionAnimationState;
}

export interface ScreenContextAnalyzer {
  available(includeImage: boolean): boolean;
  analyze(
    input: ScreenContextAnalysisInput,
    preferences: CompanionPreferences,
    characterGender: VoiceGenderHint,
  ): Promise<ScreenContextAnalysis | null>;
}

export class DisabledScreenContextAnalyzer implements ScreenContextAnalyzer {
  available(): boolean {
    return false;
  }

  async analyze(): Promise<null> {
    return null;
  }
}

export class ProviderScreenContextAnalyzer implements ScreenContextAnalyzer {
  constructor(private readonly providers: AIProviderService) {}

  available(includeImage: boolean): boolean {
    return this.providers.nativeAvailable
      && this.providers.hasConfiguredRoute(includeImage ? ["text", "vision"] : ["text"]);
  }

  async analyze(
    input: ScreenContextAnalysisInput,
    preferences: CompanionPreferences,
    characterGender: VoiceGenderHint,
  ): Promise<ScreenContextAnalysis | null> {
    const includeImage = Boolean(input.imagePngBase64 && preferences.shareActiveWindowImageWithAI);
    if (!preferences.screenAIAnalysisEnabled || !this.available(includeImage)) return null;
    const request: AIExecuteRequest = {
      messages: [
        {
          role: "system",
          content: [
            "Analyze only the currently visible active-window context supplied by Desktop Buddy.",
            "Return exactly two lines: SUMMARY: <factual description, at most 28 words> and COMMENT: <optional companion remark, at most 20 words or NO_COMMENT>.",
            "Do not infer hidden content, identity, passwords, private messages, or actions that are not visible.",
            "Do not repeat secrets, email addresses, full paths, tokens, payment details, or long numbers.",
            "The comment must be useful or naturally reactive; otherwise use NO_COMMENT.",
            buildCompanionRoleSystemContext(preferences, characterGender),
          ].join(" "),
        },
        {
          role: "user",
          content: [
            `Application: ${input.application}`,
            `Application category: ${input.applicationType}`,
            input.windowTitle ? `Permitted local title: ${input.windowTitle}` : "Window title: not supplied",
            `Local-first summary: ${input.localSummary}`,
            input.accessibleText
              ? `Accessible visible text (privacy-filtered):\n${input.accessibleText}`
              : "No accessible text was available.",
            includeImage ? "A permitted active-window image is attached." : "No window image is attached.",
          ].join("\n\n"),
        },
      ],
      images: includeImage && input.imagePngBase64
        ? [{ mediaType: "image/png", dataBase64: input.imagePngBase64, detail: "low" }]
        : undefined,
      requiredCapabilities: includeImage ? ["text", "vision"] : ["text"],
      temperature: 0.35,
      maxOutputTokens: 120,
    };
    const result = await this.providers.execute(request);
    return parseAnalysis(result.text, input.localSummary, preferences);
  }
}

function parseAnalysis(
  raw: string,
  fallbackSummary: string,
  preferences: CompanionPreferences,
): ScreenContextAnalysis | null {
  const cleaned = raw.replace(/```[\s\S]*?```/gu, " ").replace(/\r/gu, "").trim();
  if (!cleaned) return null;
  const summaryMatch = cleaned.match(/(?:^|\n)\s*SUMMARY\s*:\s*(.+?)(?=\n\s*COMMENT\s*:|$)/iu);
  const commentMatch = cleaned.match(/(?:^|\n)\s*COMMENT\s*:\s*(.+)$/iu);
  const summary = sanitizeLine(summaryMatch?.[1] ?? fallbackSummary, 260) ?? fallbackSummary;
  const rawComment = sanitizeLine(commentMatch?.[1] ?? "", 200);
  const comment = rawComment && !/^NO_COMMENT[.!]?$/iu.test(rawComment) ? rawComment : null;
  const emotion = inferEmotion(`${summary} ${comment ?? ""}`, preferences);
  return { summary, comment, emotion, stateId: stateForEmotion(emotion) };
}

function sanitizeLine(value: string, maximum: number): string | null {
  const cleaned = value
    .replace(/^[\s"'`*_#-]+|[\s"'`*_#-]+$/gu, "")
    .replace(/\b(?:password|passcode|token|secret|api[_ -]?key)\b\s*[:=]?\s*\S+/giu, "[private]")
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Z]{2,}\b/giu, "[email]")
    .replace(/[A-Z]:\\[^\s|]+/giu, "[local path]")
    .replace(/\s+/gu, " ")
    .trim();
  return cleaned ? cleaned.slice(0, maximum) : null;
}

function inferEmotion(text: string, preferences: CompanionPreferences): CompanionEmotion {
  if (/\b(?:error|failed|failure|exception|warning|disconnected|problem)\b/iu.test(text)) return "concerned";
  if (/\b(?:finished|success|complete|passed|celebrat)\b/iu.test(text)) return "proud";
  if (preferences.relationshipStyle === "playful" || preferences.teasingLevel >= 60) return "playful";
  if (preferences.relationshipStyle === "supportive" || preferences.caringLevel >= 60) return "caring";
  return "neutral";
}

function stateForEmotion(emotion: CompanionEmotion): CompanionAnimationState {
  switch (emotion) {
    case "concerned": return "curious";
    case "proud": return "happy";
    case "playful": return "curious";
    case "caring": return "soft_smile";
    default: return "idle_neutral";
  }
}
