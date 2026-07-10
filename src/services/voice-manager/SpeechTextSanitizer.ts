export interface RecognizedSpeechCleanup {
  readonly text: string;
  readonly recognizerCensoredWord: boolean;
}

const EXPRESSION_CUE = /(?:smiles?|grins?|laughs?|giggles?|sighs?|frowns?|blushes?|gasps?|nods?|shakes? (?:her|his|their) head|looks? (?:angry|annoyed|sad|happy|surprised|embarrassed|proud|sleepy|curious)|angry|annoyed|sad|happy|surprised|embarrassed|proud|sleepy|curious|focused|confused|disgusted|loving|amused|sarcastic|condescending|angrily|sarcastically|condescendingly|sadly|happily|softly|proudly|sleepily)/iu;

/**
 * Converts assistant output into human-facing text.
 *
 * This is also the final safety boundary before UI/TTS. If a provider's known
 * conversation-envelope JSON leaks past parsing, only its reply field is kept.
 * Reaction/memory/task fields are never displayed or spoken.
 */
export function sanitizeAssistantText(value: string): string {
  const visible = extractKnownEnvelopeReply(value) ?? value;
  return stripExpressionCues(visible)
    .replace(/```[\s\S]*?```/g, block => block.replace(/```(?:\w+)?/g, ""))
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/_([^_\n]+)_/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/\s+\*\s+/g, " times ")
    .replace(/\*+/g, "")
    .replace(/#{1,6}\s*/g, "")
    .replace(/\[(.*?)\]\((.*?)\)/g, "$1")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Browser/WebView speech recognition can censor profanity before Desktop Buddy
 * receives the transcript. We remove the visible stars and mark the missing
 * token honestly; exact recovery requires an uncensored recognizer such as a
 * later local Whisper adapter.
 */
export function cleanRecognizedSpeech(value: string): RecognizedSpeechCleanup {
  const recognizerCensoredWord = /\*{2,}/u.test(value);
  return {
    text: value.replace(/\*{2,}/g, "[censored word]").replace(/\s+/g, " ").trim(),
    recognizerCensoredWord,
  };
}

export function prepareNaturalSpeechText(value: string): string {
  return sanitizeAssistantText(value)
    .replace(/\s*\n+\s*/g, ". ")
    .replace(/\s*;\s*/g, ", ")
    .replace(/\.{3,}/g, "…")
    .replace(/\s+/g, " ")
    .trim();
}

function extractKnownEnvelopeReply(value: string): string | null {
  const raw = value.trim().replace(/^```(?:json)?\s*/iu, "").replace(/\s*```$/u, "");
  if (!looksLikeKnownEnvelope(raw)) return null;
  for (const field of ["reply", "text", "answer"] as const) {
    const fieldMatch = new RegExp(`["']?${field}["']?\\s*:`, "iu").exec(raw);
    if (!fieldMatch) continue;
    let cursor = fieldMatch.index + fieldMatch[0].length;
    while (cursor < raw.length && /\s/u.test(raw[cursor])) cursor += 1;
    const quote = raw[cursor];
    if (quote === '"' || quote === "'") {
      const extracted = readQuotedValue(raw, cursor);
      if (extracted?.trim()) return extracted.trim();
    }
    const next = findNextEnvelopeField(raw, cursor);
    const unquoted = raw.slice(cursor, next < 0 ? raw.length : next)
      .replace(/[,}\s]+$/u, "")
      .trim();
    if (unquoted) return unquoted;
  }
  return null;
}

function looksLikeKnownEnvelope(value: string): boolean {
  const reaction = /["']?reaction["']?\s*:/iu.test(value);
  const memory = /["']?memoryProposals["']?\s*:/iu.test(value);
  const task = /["']?taskIntent["']?\s*:/iu.test(value);
  const reply = /["']?(?:reply|answer|text)["']?\s*:/iu.test(value);
  return reply && (reaction || memory || task);
}

function readQuotedValue(value: string, start: number): string | null {
  const quote = value[start];
  let result = "";
  let escaped = false;
  for (let index = start + 1; index < value.length; index += 1) {
    const character = value[index];
    if (escaped) {
      result += decodeEscape(character);
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (character === quote) return result;
    result += character;
  }
  const next = findNextEnvelopeField(value, start + 1);
  const truncated = value.slice(start + 1, next < 0 ? value.length : next)
    .replace(/[,}\s]+$/u, "")
    .trim();
  return truncated || null;
}

function findNextEnvelopeField(value: string, start: number): number {
  const match = /[,}]\s*["']?(?:reaction|memoryProposals|taskIntent|reply|text|answer)["']?\s*:/giu;
  match.lastIndex = start;
  return match.exec(value)?.index ?? -1;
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

function stripExpressionCues(value: string): string {
  return value
    // Remove structured labels if a model mistakenly put them in reply.
    .replace(/^\s*(?:expression|emotion|reaction|motion|animation)\s*:\s*[^\n]+\n?/gimu, "")
    // Remove stage directions such as *smiles*, [angry], or (sarcastically).
    .replace(/(?:^|\s)(?:\*([^*\n]{1,80})\*|\[([^\]\n]{1,80})\]|\(([^)\n]{1,80})\))(?=\s|[,.!?]|$)/giu, (whole, star, bracket, parenthesis) => {
      const cue = String(star ?? bracket ?? parenthesis ?? "").trim();
      return EXPRESSION_CUE.test(cue) ? " " : whole;
    })
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .trim();
}
