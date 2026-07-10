import { LocalDemoVoiceAgent } from "../../services/voice-manager/LocalDemoVoiceAgent";
import { matchConversationPreset } from "../../services/voice-manager/ConversationPresetLibrary";
import { sanitizeAssistantText } from "../../services/voice-manager/SpeechTextSanitizer";
import { languageBase, resolveLanguageIntent } from "../../services/voice-manager/LanguageIntentResolver";
import type {
  VoiceAgentRequest,
  VoiceAgentResponse,
  VoiceConversationAgent,
} from "../../services/voice-manager/VoiceConversationTypes";
import type { MemoryEntry } from "../models/MemoryTypes";
import {
  detectCollectionMention,
  predicateLabel,
  readStructuredRecord,
} from "../structured/StructuredMemory";
import { normalizeMemoryText } from "../vectors/HashedTokenVectorizer";
import { MemoryService } from "../services/MemoryService";

export class MemoryAwareVoiceAgent implements VoiceConversationAgent {
  readonly id = "memory-aware-agent-v4";
  readonly label = "Structured memory + secure routed AI";

  constructor(
    private readonly memory: MemoryService,
    private readonly delegate: VoiceConversationAgent = new LocalDemoVoiceAgent(),
  ) {}

  async respond(request: VoiceAgentRequest): Promise<VoiceAgentResponse> {
    const text = request.text.trim();
    const originalText = request.originalText?.trim() || text;
    const normalized = text.toLocaleLowerCase();
    const replyLanguage = request.replyLanguage ?? request.language;
    const languageIntent = resolveLanguageIntent(text, {
      replyLanguageMode: request.replyLanguageMode ?? "follow-input",
      replyLanguage: request.replyLanguage ?? request.language,
      detectedInputLanguage: request.detectedInputLanguage ?? request.inputLanguage ?? request.language,
      speakerGender: request.characterGender ?? "feminine",
    });

    const preset = languageIntent && !languageIntent.remainingText
      ? null
      : matchConversationPreset(
          text,
          request.casualStopCommandsEnabled ?? true,
          request.replyLanguage ?? request.language,
          request.characterGender ?? "feminine",
        );
    const collection = detectCollectionMention(text);
    const specialMemoryRequest = Boolean(collection && asksForCollectionStack(normalized))
      || asksForSuitability(normalized)
      || asksForPersonProfile(normalized)
      || asksForAllMemory(normalized)
      || asksForSpecificMemory(normalized);
    const directMemory = request.memoryMode === "normal" && !preset
      ? await this.memory.resolveDirectQuestion(text, replyLanguage)
      : null;
    const reusableAnswer = request.memoryMode === "normal" && !preset && !specialMemoryRequest && !directMemory
      ? await this.memory.findReusableAnswer(text)
      : null;

    if (request.memoryMode === "normal") {
      await this.memory.recordConversationTurn({
        sessionId: request.sessionId,
        role: "user",
        content: originalText,
        source: "voice-or-typed-conversation",
        mode: request.memoryMode,
      });
    }

    let response: VoiceAgentResponse;
    if (languageIntent && !languageIntent.remainingText) {
      response = {
        text: languageIntent.confirmation,
        emotion: "focused",
        source: "local-language-command",
      };
    } else if (preset) {
      response = preset;
    } else if (directMemory?.standalone) {
      response = {
        text: directMemory.answer,
        emotion: "focused",
        source: directMemory.source,
      };
    } else if (reusableAnswer) {
      response = {
        text: reusableAnswer.content,
        emotion: "focused",
        source: "local-stable-answer-cache",
      };
    } else if (collection && asksForCollectionStack(normalized)) {
      const entries = await this.memory.listCollection(collection.key);
      response = entries.length > 0
        ? {
            text: collectionStackResponse(
              replyLanguage,
              collection.label,
              entries.map((entry, index) => `${index + 1}, ${readStructuredRecord(entry)?.object ?? entry.content}`).join("; "),
            ),
            emotion: "focused",
            source: this.id,
          }
        : {
            text: emptyCollectionResponse(replyLanguage, collection.label),
            emotion: "curious",
            source: this.id,
          };
    } else if (asksForSuitability(normalized)) {
      const profile = await this.memory.listPersonProfile(text);
      response = profile.person && profile.entries.length > 0
        ? await reasonAboutSuitability(text, profile.person.label, profile.entries, request, this.delegate, this.id)
        : {
            text: missingSuitabilityProfileResponse(replyLanguage),
            emotion: "curious",
            source: this.id,
          };
    } else if (asksForPersonProfile(normalized)) {
      const profile = await this.memory.listPersonProfile(text);
      response = profile.person && profile.entries.length > 0
        ? {
            text: personProfileResponse(
              replyLanguage,
              profile.person.label,
              formatProfileForSpeech(profile.entries, replyLanguage),
            ),
            emotion: "focused",
            source: this.id,
          }
        : {
            text: missingPersonProfileResponse(replyLanguage),
            emotion: "confused",
            source: this.id,
          };
    } else if (asksForAllMemory(normalized)) {
      const facts = await this.memory.listFacts(20);
      response = facts.length > 0
        ? {
            text: allMemoryResponse(replyLanguage, facts.map(formatFactForSpeech).join(" ")),
            emotion: "focused",
            source: this.id,
          }
        : {
            text: emptyMemoryResponse(replyLanguage),
            emotion: "curious",
            source: this.id,
          };
    } else {
      const retrievedMemory = request.memoryMode === "normal"
        ? await this.memory.buildAgentContext(text, asksForSpecificMemory(normalized) ? 20 : 10)
        : "";
      const memoryContext = [
        directMemory?.evidence ?? "",
        retrievedMemory,
      ].filter(Boolean).join("\n\n");
      response = await this.delegate.respond({ ...request, memoryContext });
    }

    response = { ...response, text: sanitizeAssistantText(response.text) };

    if (request.memoryMode === "normal" && response.memoryProposals?.length) {
      await this.memory.ingestAIProposals(response.memoryProposals, request.sessionId);
    }

    if (request.memoryMode === "normal") {
      await this.memory.recordConversationTurn({
        sessionId: request.sessionId,
        role: "assistant",
        content: response.text,
        source: response.source,
        mode: request.memoryMode,
      });
      await this.memory.recordQuestionAnswer({
        sessionId: request.sessionId,
        question: originalText,
        answer: response.text,
        source: response.source,
        mode: request.memoryMode,
      });
    }

    return response;
  }
}

function asksForAllMemory(normalized: string): boolean {
  return /\b(what do you remember|what do you know about me|show my memories|tell me what you remember)\b/.test(normalized);
}

function asksForSpecificMemory(normalized: string): boolean {
  return /\b(do you remember|what is my|what are my|who am i|my favou?rite|what do i like)\b/.test(normalized);
}

function asksForCollectionStack(normalized: string): boolean {
  return /\b(list|names|stack|stored|saved|remember|what|which|show|tell me)\b/.test(normalized)
    && /\b(my|i have|have i|did i)\b/.test(normalized);
}

function asksForPersonProfile(normalized: string): boolean {
  return /\b(what do you remember about|what do you know about|tell me about|what does .+ like|what does .+ dislike|show .+ profile|person profile)\b/.test(normalized);
}

function asksForSuitability(normalized: string): boolean {
  return /\b(suitable|good gift|bad gift|should i give|would .+ like|gift for|buy for|recommend for)\b/.test(normalized);
}

async function reasonAboutSuitability(
  text: string,
  person: string,
  entries: readonly MemoryEntry[],
  request: VoiceAgentRequest,
  delegate: VoiceConversationAgent,
  source: string,
): Promise<VoiceAgentResponse> {
  const query = normalizeMemoryText(text);
  let positive = 0;
  let negative = 0;
  const directEvidence: string[] = [];

  for (const entry of entries) {
    const record = readStructuredRecord(entry);
    if (!record) continue;
    const object = normalizeMemoryText(record.object);
    if (!object || !query.includes(object)) continue;
    if (["dislikes", "does-not-want", "does-not-want-to-watch"].includes(record.predicate)) {
      negative += 3;
      directEvidence.push(`${person} ${localizedPredicateLabel(record.predicate, request.replyLanguage ?? request.language)} ${record.object}`);
    } else if (record.predicate === "likes" || record.predicate === "wants" || record.predicate === "wants-to-watch" || record.predicate.startsWith("favorite-")) {
      positive += 2;
      directEvidence.push(`${person} ${localizedPredicateLabel(record.predicate, request.replyLanguage ?? request.language)} ${record.object}`);
    }
  }

  if (negative > positive) {
    return {
      text: unsuitableResponse(request.replyLanguage ?? request.language, person, directEvidence.join("; ")),
      emotion: "focused",
      source,
    };
  }
  if (positive > 0) {
    return {
      text: suitableResponse(request.replyLanguage ?? request.language, person, directEvidence.join("; ")),
      emotion: "happy",
      source,
    };
  }

  const profileContext = entries
    .map(entry => {
      const record = readStructuredRecord(entry);
      return record ? `${person} ${predicateLabel(record.predicate)} ${record.object}.` : entry.content;
    })
    .join("\n");
  return delegate.respond({
    ...request,
    memoryContext: `Named-person profile for ${person}:
${profileContext}`,
  });
}
function formatProfileForSpeech(entries: readonly MemoryEntry[], language: string): string {
  return entries
    .map(entry => {
      const record = readStructuredRecord(entry);
      return record
        ? `${localizedPredicateLabel(record.predicate, language)} ${record.object}`
        : formatFactForSpeech(entry);
    })
    .join("; ");
}

function localizedPredicateLabel(predicate: string, language: string): string {
  const base = languageBase(language);
  const labels: Record<string, Record<string, string>> = {
    hi: { likes: "पसंद करता/करती है", dislikes: "पसंद नहीं करता/करती है", wants: "चाहता/चाहती है", "does-not-want": "नहीं चाहता/चाहती है", "wants-to-watch": "देखना चाहता/चाहती है", "does-not-want-to-watch": "देखना नहीं चाहता/चाहती है" },
    es: { likes: "le gusta", dislikes: "no le gusta", wants: "quiere", "does-not-want": "no quiere", "wants-to-watch": "quiere ver", "does-not-want-to-watch": "no quiere ver" },
    ru: { likes: "любит", dislikes: "не любит", wants: "хочет", "does-not-want": "не хочет", "wants-to-watch": "хочет посмотреть", "does-not-want-to-watch": "не хочет смотреть" },
  };
  return labels[base]?.[predicate] ?? predicateLabel(predicate);
}

function collectionStackResponse(language: string, label: string, items: string): string {
  switch (languageBase(language)) {
    case "hi": return `आपकी ${label} सूची, उसी क्रम में जिसमें आपने बताया था: ${items}।`;
    case "es": return `Tu lista de ${label}, en el orden en que me la diste, es: ${items}.`;
    case "ru": return `Ваш список ${label} в том порядке, в котором вы его называли: ${items}.`;
    default: return `Your ${label} stack, in the order you told me, is: ${items}.`;
  }
}

function emptyCollectionResponse(language: string, label: string): string {
  switch (languageBase(language)) {
    case "hi": return `आपकी ${label} सूची में अभी कुछ भी नहीं है। आप कह सकते हैं: मेरी ${label} सूची में एक नाम जोड़ो।`;
    case "es": return `Todavía no tengo nada en tu lista de ${label}. Puedes pedirme que añada un nombre.`;
    case "ru": return `В вашем списке ${label} пока ничего нет. Вы можете попросить добавить название.`;
    default: return `I do not have anything in your ${label} stack yet. You can say, add a name to my ${label} list.`;
  }
}

function missingSuitabilityProfileResponse(language: string): string {
  switch (languageBase(language)) {
    case "hi": return "मेरे पास उस व्यक्ति की पसंद के बारे में पर्याप्त पुष्टि की हुई जानकारी नहीं है। पहले उसका नाम और उसे क्या पसंद या नापसंद है, यह बताइए।";
    case "es": return "Todavía no tengo un perfil coincidente con suficientes preferencias confirmadas. Dime su nombre y lo que le gusta, evita o desea.";
    case "ru": return "У меня пока недостаточно подтверждённых предпочтений этого человека. Сначала назовите имя и расскажите, что ему нравится или не нравится.";
    default: return "I do not have a matching person profile with enough saved preferences yet. Tell me the person's name and what they like, dislike, want, or avoid first.";
  }
}

function personProfileResponse(language: string, person: string, profile: string): string {
  switch (languageBase(language)) {
    case "hi": return `${person} के बारे में मुझे यह याद है: ${profile}`;
    case "es": return `Esto es lo que recuerdo sobre ${person}: ${profile}`;
    case "ru": return `Вот что я помню о ${person}: ${profile}`;
    default: return `Here is what I remember about ${person}: ${profile}`;
  }
}

function missingPersonProfileResponse(language: string): string {
  switch (languageBase(language)) {
    case "hi": return "उस व्यक्ति की कोई पुष्टि की हुई प्रोफ़ाइल नहीं मिली। कुछ कथन Memory review queue में भी हो सकते हैं।";
    case "es": return "No encontré un perfil confirmado para esa persona. Algunas afirmaciones pueden estar en la cola de revisión de memoria.";
    case "ru": return "Подтверждённый профиль этого человека не найден. Некоторые сведения могут ждать проверки памяти.";
    default: return "I could not find a confirmed profile for that person. Named-person statements may also be waiting in the Memory review queue.";
  }
}

function allMemoryResponse(language: string, facts: string): string {
  switch (languageBase(language)) {
    case "hi": return `मुझे यह याद है: ${facts}`;
    case "es": return `Esto es lo que recuerdo: ${facts}`;
    case "ru": return `Вот что я помню: ${facts}`;
    default: return `Here is what I remember: ${facts}`;
  }
}

function emptyMemoryResponse(language: string): string {
  switch (languageBase(language)) {
    case "hi": return "अभी कोई पुष्टि की हुई स्थायी जानकारी सेव नहीं है। सामान्य सुरक्षित बातचीत episodic memory में फिर भी मौजूद हो सकती है।";
    case "es": return "Todavía no tengo datos confirmados guardados. Las conversaciones seguras pueden seguir existiendo como memoria episódica.";
    case "ru": return "Подтверждённых сохранённых фактов пока нет. Обычные безопасные разговоры могут оставаться в эпизодической памяти.";
    default: return "I do not have any saved confirmed facts yet. Ordinary safe conversation turns may still exist as episodic memory.";
  }
}

function unsuitableResponse(language: string, person: string, evidence: string): string {
  switch (languageBase(language)) {
    case "hi": return `यह उपयुक्त नहीं लगता, क्योंकि यह ${person} की सेव की हुई पसंद से सीधे टकराता है: ${evidence}।`;
    case "es": return `No parece adecuado porque entra en conflicto directo con una preferencia guardada de ${person}: ${evidence}.`;
    case "ru": return `Похоже, это не подходит, потому что прямо противоречит сохранённому предпочтению ${person}: ${evidence}.`;
    default: return `It does not look suitable because it directly conflicts with ${person}'s saved preference: ${evidence}.`;
  }
}

function suitableResponse(language: string, person: string, evidence: string): string {
  switch (languageBase(language)) {
    case "hi": return `यह काफी उपयुक्त लगता है, क्योंकि यह ${person} की सेव की हुई पसंद से सीधे मेल खाता है: ${evidence}। फिर भी यह अनुमान है, गारंटी नहीं।`;
    case "es": return `Parece razonablemente adecuado porque coincide directamente con una preferencia guardada de ${person}: ${evidence}. Sigue siendo una valoración, no una garantía.`;
    case "ru": return `Это выглядит достаточно подходящим, потому что прямо совпадает с сохранённым предпочтением ${person}: ${evidence}. Это оценка, а не гарантия.`;
    default: return `It looks reasonably suitable because it directly matches ${person}'s saved preference: ${evidence}. This is still a judgment, not a guarantee.`;
  }
}

function formatFactForSpeech(entry: MemoryEntry): string {
  return entry.content.replace(/\s+/g, " ").trim();
}
