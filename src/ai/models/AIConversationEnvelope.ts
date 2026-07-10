import type {
  AIMemoryType,
  CharacterReactionDirective,
  MemoryProposal,
  TaskIntentProposal,
  VoiceResponseEmotion,
} from "../../services/voice-manager/VoiceConversationTypes";
import { sanitizeAssistantText } from "../../services/voice-manager/SpeechTextSanitizer";

export interface ParsedAIConversationEnvelope {
  readonly reply: string;
  readonly emotion: VoiceResponseEmotion;
  readonly reaction: CharacterReactionDirective | null;
  readonly memoryProposals: readonly MemoryProposal[];
  readonly taskIntent: TaskIntentProposal | null;
  readonly recoveredFromMalformedEnvelope: boolean;
}

const MOODS = new Set([
  "neutral", "happy", "amused", "loving", "curious", "confused", "annoyed",
  "angry", "disgusted", "sarcastic", "condescending", "sad", "scared",
  "surprised", "embarrassed", "proud", "sleepy", "focused",
]);
const EXPRESSIONS = new Set([
  "idle_neutral", "happy", "soft_smile", "closed_eye_smile", "curious", "thinking",
  "focused", "annoyed", "angry", "disgusted", "sad", "surprised", "embarrassed",
  "proud", "sleepy",
]);
const MOTIONS = new Set([
  "idle_neutral", "happy", "curious", "focused", "annoyed", "angry", "disgusted",
  "sad", "surprised", "embarrassed", "proud", "sleepy",
]);
const MEMORY_TYPES = new Set<AIMemoryType>([
  "fact", "collection-item", "entity-relation", "decision", "correction", "qa", "temporary",
]);
const SUBJECT_TYPES = new Set(["user", "person", "project", "topic"]);
const KNOWN_ENVELOPE_KEYS = ["reply", "text", "answer", "reaction", "memoryProposals", "taskIntent"] as const;

/**
 * Parse provider output at the trust boundary.
 *
 * Providers occasionally return truncated or almost-valid JSON. The old
 * fallback forwarded that entire JSON blob to the chat bubble and TTS. This
 * parser now recovers the human-facing reply independently and treats every
 * structured field as optional. Known envelope JSON is never returned as the
 * visible reply.
 */
export function parseAIConversationEnvelope(raw: string): ParsedAIConversationEnvelope {
  const cleaned = normalizeProviderOutput(raw);
  const parsed = parseObject(cleaned);
  if (parsed) return fromObject(parsed, false);

  const recoveredReply = extractStringField(cleaned, ["reply", "text", "answer"]);
  const recoveredReaction = parseReaction(parseFieldObject(cleaned, "reaction"));
  const recoveredMemory = parseMemoryProposals(parseFieldArray(cleaned, "memoryProposals"));
  const recoveredTask = parseTaskIntent(parseFieldObject(cleaned, "taskIntent"));

  if (recoveredReply) {
    return {
      reply: sanitizeAssistantText(recoveredReply),
      emotion: mapMoodToVoiceEmotion(recoveredReaction?.mood),
      reaction: recoveredReaction,
      memoryProposals: recoveredMemory,
      taskIntent: recoveredTask,
      recoveredFromMalformedEnvelope: true,
    };
  }

  // If this looks like our internal envelope, never speak the raw structure.
  // A short honest response is safer than reading memory/reaction JSON aloud.
  if (looksLikeConversationEnvelope(cleaned)) {
    return {
      reply: "I could not format that response correctly. Please ask me again.",
      emotion: "confused",
      reaction: {
        mood: "confused",
        intensity: 0.22,
        expressionId: "thinking",
        motionStateId: "focused",
      },
      memoryProposals: [],
      taskIntent: null,
      recoveredFromMalformedEnvelope: true,
    };
  }

  return fallback(cleaned);
}

export function aiEnvelopeInstruction(): string {
  return [
    "Return exactly one valid JSON object and no Markdown fences.",
    "The reply field is the only text shown or spoken to the user. Never place reaction labels, stage directions, memory objects, task objects, JSON fragments, or schema commentary inside reply.",
    "Required shape:",
    '{"reply":"ordinary human-facing text","reaction":{"mood":"neutral|happy|amused|loving|curious|confused|annoyed|angry|disgusted|sarcastic|condescending|sad|scared|surprised|embarrassed|proud|sleepy|focused","intensity":0.0,"expressionId":"approved expression or null","motionStateId":"approved motion or null"},"memoryProposals":[],"taskIntent":null}',
    "Escape quotation marks and line breaks correctly so the JSON remains valid.",
    "Approved expressionId values: idle_neutral, happy, soft_smile, closed_eye_smile, curious, thinking, focused, annoyed, angry, disgusted, sad, surprised, embarrassed, proud, sleepy.",
    "Approved motionStateId values: idle_neutral, happy, curious, focused, annoyed, angry, disgusted, sad, surprised, embarrassed, proud, sleepy.",
    "Never write expressions such as *smiles*, [angry], (sarcastically), Emotion:, Reaction:, or animation names inside reply. Select them only through reaction.",
    "Never use celebration for an ordinary conversation reply. Celebration is reserved for a separately monitored task completing.",
    "Select a reaction that matches both the meaning and delivery of the reply. Sarcastic or condescending delivery is allowed only when contextually appropriate and must not become abusive.",
    "Use restrained intensity. Strong anger, fear, sadness, or embarrassment should be rare and justified by the current message.",
    "Voice rate and pitch are controlled locally from the selected mood; do not output numeric prosody or arbitrary Live2D parameters.",
    "memoryProposals may contain at most six objects. Each may use: content, category, importance 1-10, confidence 0-1, rationale, memoryType, subjectType, subjectLabel, predicate, object, collectionKey, collectionLabel, aliases, supersedes.",
    "Allowed memoryType values: fact, collection-item, entity-relation, decision, correction, qa, temporary.",
    "For a collection item, provide a concrete object and a canonical collectionKey such as anime, movie, series, game, book, song, food, restaurant, place, project-idea, gift-idea, or api-provider.",
    "Classify known titles by what they actually are. Example: 'I would like to watch Naruto' should be collection-item, collectionKey anime, predicate wants-to-watch, object Naruto. 'I would like to watch Bleach' belongs in the same anime collection.",
    "Do not turn a whole session into one memory blob. Propose separate structured items for distinct facts, decisions, corrections, relationships, or collection entries.",
    "If classification is uncertain, lower confidence below 0.90 so Desktop Buddy places it in Review. Never invent a title category just to sound certain.",
    "Include only information the user expressed, corrected, decided, preferred, or explicitly asked to remember. Do not store assistant speculation, passwords, API keys, OTPs, private keys, tokens, or precise addresses.",
    "taskIntent is null unless the user clearly asks for a multi-step task. When present use title, description, requiresApproval, and suggestedAgent.",
  ].join("\n");
}

function fromObject(parsed: Record<string, unknown>, recovered: boolean): ParsedAIConversationEnvelope {
  const rawReply = stringValue(parsed.reply) || stringValue(parsed.text) || stringValue(parsed.answer);
  const reaction = parseReaction(parsed.reaction);
  return {
    reply: rawReply
      ? sanitizeAssistantText(rawReply)
      : "I could not format that response correctly. Please ask me again.",
    emotion: rawReply ? mapMoodToVoiceEmotion(reaction?.mood) : "confused",
    reaction: rawReply ? reaction : null,
    memoryProposals: rawReply ? parseMemoryProposals(parsed.memoryProposals) : [],
    taskIntent: rawReply ? parseTaskIntent(parsed.taskIntent) : null,
    recoveredFromMalformedEnvelope: recovered,
  };
}

function normalizeProviderOutput(raw: string): string {
  let cleaned = raw.replace(/^\uFEFF/u, "").trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "").trim();

  // Some OpenAI-compatible endpoints return the JSON object as a quoted JSON
  // string. Decode that single wrapper before inspecting the object.
  if (cleaned.startsWith('"') && cleaned.endsWith('"')) {
    try {
      const decoded = JSON.parse(cleaned) as unknown;
      if (typeof decoded === "string") cleaned = decoded.trim();
    } catch {
      // Continue with tolerant field extraction below.
    }
  }
  return cleaned;
}

function parseObject(raw: string): Record<string, unknown> | null {
  const objectSlice = extractBalancedValue(raw, raw.indexOf("{"));
  if (!objectSlice) return null;
  try {
    const value = JSON.parse(objectSlice) as unknown;
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function parseFieldObject(raw: string, field: string): Record<string, unknown> | null {
  const value = extractFieldValue(raw, field);
  if (!value || value === "null") return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseFieldArray(raw: string, field: string): unknown[] | null {
  const value = extractFieldValue(raw, field);
  if (!value || value === "null") return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function extractFieldValue(raw: string, field: string): string | null {
  const match = findField(raw, field);
  if (!match) return null;
  let cursor = skipWhitespace(raw, match.valueStart);
  if (raw.startsWith("null", cursor)) return "null";
  if (raw[cursor] === "{" || raw[cursor] === "[") return extractBalancedValue(raw, cursor);
  if (raw[cursor] === '"' || raw[cursor] === "'") {
    const extracted = readQuoted(raw, cursor);
    return extracted ? JSON.stringify(extracted.value) : null;
  }
  const end = findNextKnownField(raw, cursor);
  return raw.slice(cursor, end < 0 ? raw.length : end).replace(/[,}\s]+$/u, "").trim() || null;
}

function extractStringField(raw: string, fields: readonly string[]): string | null {
  for (const field of fields) {
    const match = findField(raw, field);
    if (!match) continue;
    const cursor = skipWhitespace(raw, match.valueStart);
    const quote = raw[cursor];
    if (quote === '"' || quote === "'") {
      const extracted = readQuoted(raw, cursor);
      if (extracted?.value.trim()) return extracted.value.trim();
    }

    // Tolerate providers that forgot quotes around a short reply value.
    const end = findNextKnownField(raw, cursor);
    const value = raw.slice(cursor, end < 0 ? raw.length : end)
      .replace(/[,}\s]+$/u, "")
      .trim();
    if (value) return value;
  }
  return null;
}

function findField(raw: string, field: string): { readonly valueStart: number } | null {
  const escaped = escapeRegExp(field);
  const pattern = new RegExp(`["']?${escaped}["']?\\s*:`, "iu");
  const match = pattern.exec(raw);
  return match ? { valueStart: match.index + match[0].length } : null;
}

function findNextKnownField(raw: string, start: number): number {
  let best = -1;
  for (const field of KNOWN_ENVELOPE_KEYS) {
    const escaped = escapeRegExp(field);
    const pattern = new RegExp(`[,}]\\s*["']?${escaped}["']?\\s*:`, "giu");
    pattern.lastIndex = start;
    const match = pattern.exec(raw);
    if (match && (best < 0 || match.index < best)) best = match.index;
  }
  return best;
}

function readQuoted(raw: string, start: number): { readonly value: string; readonly end: number } | null {
  const quote = raw[start];
  if (quote !== '"' && quote !== "'") return null;
  let value = "";
  let escaped = false;
  for (let index = start + 1; index < raw.length; index += 1) {
    const character = raw[index];
    if (escaped) {
      value += decodeEscape(character);
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (character === quote) return { value, end: index + 1 };
    value += character;
  }

  // Truncated string: stop before the next known field instead of returning
  // the entire reaction/memory tail as visible text.
  const nextField = findNextKnownField(raw, start + 1);
  const truncated = raw.slice(start + 1, nextField < 0 ? raw.length : nextField)
    .replace(/[,}\s]+$/u, "")
    .trim();
  return truncated ? { value: truncated, end: nextField < 0 ? raw.length : nextField } : null;
}

function decodeEscape(character: string): string {
  switch (character) {
    case "n": return "\n";
    case "r": return "\r";
    case "t": return "\t";
    case "b": return "\b";
    case "f": return "\f";
    case "\\": return "\\";
    case '"': return '"';
    case "'": return "'";
    default: return character;
  }
}

function extractBalancedValue(raw: string, start: number): string | null {
  if (start < 0) return null;
  const opening = raw[start];
  const closing = opening === "{" ? "}" : opening === "[" ? "]" : null;
  if (!closing) return null;

  let depth = 0;
  let quote: string | null = null;
  let escaped = false;
  for (let index = start; index < raw.length; index += 1) {
    const character = raw[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === opening) depth += 1;
    else if (character === closing) {
      depth -= 1;
      if (depth === 0) return raw.slice(start, index + 1);
    }
  }
  return null;
}

function looksLikeConversationEnvelope(value: string): boolean {
  const matches = KNOWN_ENVELOPE_KEYS.filter(key => new RegExp(`["']?${escapeRegExp(key)}["']?\\s*:`, "iu").test(value));
  return matches.includes("reaction") || matches.includes("memoryProposals") || matches.length >= 2;
}

function parseReaction(value: unknown): CharacterReactionDirective | null {
  if (!isRecord(value)) return null;
  const mood = stringValue(value.mood);
  if (!MOODS.has(mood)) return null;
  const expression = stringValue(value.expressionId);
  const motion = stringValue(value.motionStateId);
  return {
    mood: mood as CharacterReactionDirective["mood"],
    intensity: clampNumber(value.intensity, 0.35),
    expressionId: EXPRESSIONS.has(expression) ? expression : null,
    motionStateId: MOTIONS.has(motion) ? motion : null,
  };
}

function parseMemoryProposals(value: unknown): MemoryProposal[] {
  if (!Array.isArray(value)) return [];
  const proposals: MemoryProposal[] = [];
  for (const item of value.slice(0, 6)) {
    if (!isRecord(item)) continue;
    const content = stringValue(item.content).trim();
    if (!content || content.length > 800) continue;
    const memoryTypeValue = stringValue(item.memoryType) as AIMemoryType;
    const subjectTypeValue = stringValue(item.subjectType);
    proposals.push({
      content,
      category: stringValue(item.category) || "ai-observation",
      importance: normalizeImportance(item.importance),
      confidence: clampNumber(item.confidence, 0.65),
      rationale: stringValue(item.rationale).slice(0, 400),
      memoryType: MEMORY_TYPES.has(memoryTypeValue) ? memoryTypeValue : undefined,
      subjectType: SUBJECT_TYPES.has(subjectTypeValue)
        ? subjectTypeValue as MemoryProposal["subjectType"]
        : undefined,
      subjectLabel: optionalString(item.subjectLabel, 120),
      predicate: optionalString(item.predicate, 80),
      object: optionalString(item.object, 240),
      collectionKey: optionalString(item.collectionKey, 80),
      collectionLabel: optionalString(item.collectionLabel, 120),
      aliases: stringArray(item.aliases, 12, 120),
      supersedes: optionalString(item.supersedes, 240) ?? null,
    });
  }
  return proposals;
}

function parseTaskIntent(value: unknown): TaskIntentProposal | null {
  if (!isRecord(value)) return null;
  const title = stringValue(value.title).trim();
  if (!title) return null;
  return {
    title: title.slice(0, 120),
    description: stringValue(value.description).slice(0, 800),
    requiresApproval: value.requiresApproval !== false,
    suggestedAgent: stringValue(value.suggestedAgent).slice(0, 100) || null,
  };
}

function mapMoodToVoiceEmotion(mood: CharacterReactionDirective["mood"] | undefined): VoiceResponseEmotion {
  switch (mood) {
    case "happy":
    case "amused": return "happy";
    case "loving": return "loving";
    case "curious": return "curious";
    case "confused": return "confused";
    case "sad": return "sad";
    case "sleepy": return "sleepy";
    case "surprised":
    case "scared":
    case "embarrassed": return "surprised";
    case "proud":
    case "condescending": return "proud";
    case "annoyed":
    case "angry":
    case "disgusted":
    case "sarcastic":
    case "focused": return "focused";
    default: return "neutral";
  }
}

function fallback(raw: string): ParsedAIConversationEnvelope {
  return {
    reply: sanitizeAssistantText(raw),
    emotion: "neutral",
    reaction: null,
    memoryProposals: [],
    taskIntent: null,
    recoveredFromMalformedEnvelope: false,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function optionalString(value: unknown, maximum: number): string | undefined {
  const text = stringValue(value).trim();
  return text ? text.slice(0, maximum) : undefined;
}

function stringArray(value: unknown, maximumItems: number, maximumLength: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .filter((item): item is string => typeof item === "string")
    .map(item => item.trim().slice(0, maximumLength))
    .filter(Boolean)
    .slice(0, maximumItems);
  return items.length > 0 ? items : undefined;
}

function normalizeImportance(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return 4;
  const scaled = number <= 1 ? number * 10 : number;
  return Math.max(1, Math.min(10, Math.round(scaled)));
}

function clampNumber(value: unknown, fallbackValue: number): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : fallbackValue;
}

function skipWhitespace(value: string, start: number): number {
  let cursor = start;
  while (cursor < value.length && /\s/u.test(value[cursor])) cursor += 1;
  return cursor;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
