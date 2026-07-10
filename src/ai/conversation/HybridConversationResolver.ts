import { CONVERSATION_PRESETS } from "../../config/ConversationPresets";
import { matchConversationPreset } from "../../services/voice-manager/ConversationPresetLibrary";
import type { VoiceAgentRequest } from "../../services/voice-manager/VoiceConversationTypes";
import { collectLocalUtilityEvidence } from "../agents/LocalUtilityResponder";

/**
 * Build local evidence for mixed utterances such as:
 *   "I love you, and can you explain this error?"
 *   "What time is it, and tell me a joke?"
 * Exact presets/utilities are still handled locally before provider routing.
 */
export function buildHybridConversationContext(request: VoiceAgentRequest): string {
  const evidence: string[] = [];
  const utilities = collectLocalUtilityEvidence(request).filter(item => !item.standalone);
  for (const utility of utilities) {
    evidence.push(`Verified local ${utility.kind}: ${utility.answer}`);
  }

  const embedded = findEmbeddedPreset(request);
  if (embedded) {
    evidence.push(
      `Embedded conversational cue (${embedded.id}): ${embedded.response}`,
      "This cue is not the whole request. Blend its social meaning naturally with the substantive answer; do not discard either part.",
    );
  }

  if (evidence.length === 0) return "";
  return [
    "The current message contains both a locally resolvable cue and a non-local request.",
    "Use the verified local evidence below, answer the remaining request with the AI, and produce one coherent reply.",
    ...evidence.map(item => `- ${item}`),
  ].join("\n");
}

function findEmbeddedPreset(request: VoiceAgentRequest): { readonly id: string; readonly response: string } | null {
  const normalized = normalize(request.text);
  if (!normalized) return null;

  for (const preset of CONVERSATION_PRESETS) {
    for (const phrase of preset.phrases) {
      const needle = normalize(phrase);
      if (!needle || normalized === needle || !containsPhrase(normalized, needle)) continue;
      const local = matchConversationPreset(
        phrase,
        false,
        request.replyLanguage ?? request.language,
        request.characterGender ?? "feminine",
      );
      if (local) return { id: preset.id, response: local.text };
    }
  }
  return null;
}

function containsPhrase(haystack: string, needle: string): boolean {
  return (` ${haystack} `).includes(` ${needle} `);
}

function normalize(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}
