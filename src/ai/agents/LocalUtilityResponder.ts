import { languageBase } from "../../services/voice-manager/LanguageIntentResolver";
import type { VoiceAgentRequest, VoiceAgentResponse } from "../../services/voice-manager/VoiceConversationTypes";

export type LocalUtilityKind = "time" | "date" | "time-zone";

export interface LocalUtilityEvidence {
  readonly kind: LocalUtilityKind;
  readonly answer: string;
  readonly source: string;
  readonly standalone: boolean;
}

export function respondToLocalUtility(request: VoiceAgentRequest): VoiceAgentResponse | null {
  const evidence = collectLocalUtilityEvidence(request);
  if (evidence.length !== 1 || !evidence[0].standalone) return null;
  return {
    text: evidence[0].answer,
    source: evidence[0].source,
    emotion: "focused",
    reaction: {
      mood: "focused",
      intensity: 0.22,
      expressionId: "focused",
      motionStateId: "focused",
    },
  };
}

/**
 * Returns trustworthy local values even when the utterance also contains an AI
 * question. The routed provider receives these values as evidence and must
 * weave them into one answer instead of discarding either half of the request.
 */
export function collectLocalUtilityEvidence(request: VoiceAgentRequest): readonly LocalUtilityEvidence[] {
  const normalized = normalize(request.text);
  const now = new Date();
  const locale = request.replyLanguage || request.language || undefined;
  const base = languageBase(locale || "en-IN");
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "local time zone";
  const kinds: LocalUtilityKind[] = [];

  if (matchesTime(normalized)) kinds.push("time");
  if (matchesDate(normalized)) kinds.push("date");
  if (matchesTimeZone(normalized)) kinds.push("time-zone");

  const standalone = kinds.length === 1 && isStandaloneUtilityRequest(normalized, kinds[0]);
  return kinds.map(kind => ({
    kind,
    answer: utilityAnswer(kind, now, locale, base, timeZone),
    source: "local-system-clock",
    standalone,
  }));
}

export function buildRuntimeContext(language: string): string {
  const now = new Date();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "unknown";
  const local = new Intl.DateTimeFormat(language || undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  }).format(now);
  const online = typeof navigator === "undefined" ? "unknown" : navigator.onLine ? "online" : "offline";
  return `Desktop runtime: ${local}. IANA time zone: ${timeZone}. Browser network status: ${online}.`;
}

function utilityAnswer(
  kind: LocalUtilityKind,
  now: Date,
  locale: string | undefined,
  base: string,
  timeZone: string,
): string {
  if (kind === "time") {
    const time = new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
      timeZoneName: "short",
    }).format(now);
    return localTimeResponse(base, time);
  }
  if (kind === "date") {
    const date = new Intl.DateTimeFormat(locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(now);
    return localDateResponse(base, date);
  }
  return localTimeZoneResponse(base, timeZone);
}

function matchesTime(normalized: string): boolean {
  return /\b(?:what(?:s| is)?|tell me|give me)?\s*(?:the\s+)?(?:current\s+)?time(?:\s+right\s+now|\s+now)?\b/iu.test(normalized)
    || /(?:अभी|इस समय).*(?:समय|टाइम)|(?:समय|टाइम).*(?:क्या|बताओ)/u.test(normalized)
    || /\b(?:qué hora es|dime la hora|hora actual)\b/iu.test(normalized)
    || /(?:который час|сколько времени)/iu.test(normalized);
}

function matchesDate(normalized: string): boolean {
  return /\b(?:what(?:s| is)?|tell me|give me)?\s*(?:the\s+)?(?:date|day|todays date|date today|day today)\b/iu.test(normalized)
    || /(?:आज).*(?:तारीख|दिन)|(?:तारीख|दिन).*(?:क्या|बताओ)/u.test(normalized)
    || /\b(?:qué fecha es|fecha de hoy|qué día es)\b/iu.test(normalized)
    || /(?:какая сегодня дата|какой сегодня день)/iu.test(normalized);
}

function matchesTimeZone(normalized: string): boolean {
  return /\b(?:what(?:s| is)?|tell me)?\s*(?:my\s+|the\s+)?time\s*zone\b/iu.test(normalized)
    || /(?:मेरा|सिस्टम).*(?:टाइम जोन|समय क्षेत्र)/u.test(normalized)
    || /\b(?:mi zona horaria|cuál es mi zona horaria)\b/iu.test(normalized)
    || /(?:мой часовой пояс|какой у меня часовой пояс)/iu.test(normalized);
}

function isStandaloneUtilityRequest(normalized: string, kind: LocalUtilityKind): boolean {
  if (/\b(?:and|also|plus|but|then|while|along with|as well as)\b/iu.test(normalized)) return false;
  if (/[;]|[.!?].+[.!?]/u.test(normalized)) return false;
  const tokens = normalized.split(/\s+/u).filter(Boolean);
  const limits: Readonly<Record<LocalUtilityKind, number>> = {
    time: 10,
    date: 11,
    "time-zone": 12,
  };
  return tokens.length <= limits[kind];
}

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{M}\p{N}:;.!?]+/gu, " ").replace(/\s+/g, " ").trim();
}

function localTimeResponse(base: string, time: string): string {
  switch (base) {
    case "hi": return `अभी ${time} हो रहे हैं। यह समय आपके कंप्यूटर की स्थानीय घड़ी से लिया गया है।`;
    case "es": return `Ahora son las ${time}. La hora proviene del reloj local de tu ordenador.`;
    case "ru": return `Сейчас ${time}. Время получено с локальных часов компьютера.`;
    case "fr": return `Il est ${time}. Cette heure provient de l’horloge locale de votre ordinateur.`;
    case "de": return `Es ist ${time}. Die Zeit stammt von der lokalen Uhr Ihres Computers.`;
    default: return `It is ${time}. That comes from your computer's local clock, not from a guessed model answer.`;
  }
}

function localDateResponse(base: string, date: string): string {
  switch (base) {
    case "hi": return `आज ${date} है।`;
    case "es": return `Hoy es ${date}.`;
    case "ru": return `Сегодня ${date}.`;
    case "fr": return `Nous sommes le ${date}.`;
    case "de": return `Heute ist ${date}.`;
    default: return `Today is ${date}.`;
  }
}

function localTimeZoneResponse(base: string, timeZone: string): string {
  switch (base) {
    case "hi": return `आपके सिस्टम का समय क्षेत्र ${timeZone} है।`;
    case "es": return `La zona horaria de tu sistema es ${timeZone}.`;
    case "ru": return `Часовой пояс вашей системы: ${timeZone}.`;
    case "fr": return `Le fuseau horaire de votre système est ${timeZone}.`;
    case "de": return `Die Zeitzone Ihres Systems ist ${timeZone}.`;
    default: return `Your system time zone is ${timeZone}.`;
  }
}
