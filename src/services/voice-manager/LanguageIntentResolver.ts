import type {
  VoiceGenderHint,
  VoiceReplyLanguageMode,
} from "./VoiceConversationTypes";

export interface LanguageOption {
  readonly tag: string;
  readonly label: string;
  readonly aliases: readonly string[];
}

export interface DetectedLanguage {
  readonly language: string;
  readonly confidence: number;
  readonly mixed: boolean;
}

export interface LanguageIntentContext {
  readonly replyLanguageMode: VoiceReplyLanguageMode;
  readonly replyLanguage: string;
  readonly detectedInputLanguage: string;
  readonly speakerGender?: VoiceGenderHint;
}

export interface LanguageIntentResult {
  readonly matched: boolean;
  readonly persistent: boolean;
  readonly mode: VoiceReplyLanguageMode;
  readonly language: string;
  readonly remainingText: string;
  readonly confirmation: string;
}

export interface SpeechLanguageSegment {
  readonly text: string;
  readonly language: string;
  readonly mixed: boolean;
}

export const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { tag: "en-IN", label: "English — India", aliases: ["english", "indian english", "अंग्रेजी", "अंग्रेज़ी"] },
  { tag: "en-US", label: "English — United States", aliases: ["american english", "us english"] },
  { tag: "en-GB", label: "English — United Kingdom", aliases: ["british english", "uk english"] },
  { tag: "hi-IN", label: "Hindi", aliases: ["hindi", "हिंदी", "हिन्दी"] },
  { tag: "es-ES", label: "Spanish", aliases: ["spanish", "español", "espanol"] },
  { tag: "ru-RU", label: "Russian", aliases: ["russian", "русский", "русском", "по-русски"] },
  { tag: "fr-FR", label: "French", aliases: ["french", "français", "francais"] },
  { tag: "de-DE", label: "German", aliases: ["german", "deutsch"] },
  { tag: "pt-BR", label: "Portuguese — Brazil", aliases: ["portuguese", "português", "portugues", "brazilian portuguese"] },
  { tag: "ar-SA", label: "Arabic", aliases: ["arabic", "العربية", "عربي"] },
  { tag: "bn-IN", label: "Bengali", aliases: ["bengali", "bangla", "বাংলা"] },
  { tag: "gu-IN", label: "Gujarati", aliases: ["gujarati", "ગુજરાતી"] },
  { tag: "mr-IN", label: "Marathi", aliases: ["marathi", "मराठी"] },
  { tag: "ta-IN", label: "Tamil", aliases: ["tamil", "தமிழ்"] },
  { tag: "te-IN", label: "Telugu", aliases: ["telugu", "తెలుగు"] },
  { tag: "pa-IN", label: "Punjabi", aliases: ["punjabi", "ਪੰਜਾਬੀ", "पंजाबी"] },
  { tag: "ur-IN", label: "Urdu", aliases: ["urdu", "اردو"] },
  { tag: "ja-JP", label: "Japanese", aliases: ["japanese", "日本語"] },
  { tag: "ko-KR", label: "Korean", aliases: ["korean", "한국어"] },
  { tag: "zh-CN", label: "Chinese — Simplified", aliases: ["chinese", "mandarin", "中文", "普通话"] },
] as const;

const LANGUAGE_BY_ALIAS = new Map<string, LanguageOption>();
for (const language of LANGUAGE_OPTIONS) {
  LANGUAGE_BY_ALIAS.set(language.tag.toLocaleLowerCase(), language);
  for (const alias of language.aliases) LANGUAGE_BY_ALIAS.set(alias.toLocaleLowerCase(), language);
}

const COMMAND_WORDS = [
  "answer", "respond", "reply", "speak", "talk", "switch", "change", "use",
  "बोलो", "बात", "जवाब", "करो", "cambia", "responde", "habla", "usa",
  "ответь", "говори", "переключись",
];

export function resolveLanguageIntent(
  text: string,
  context: LanguageIntentContext,
): LanguageIntentResult | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const normalized = normalize(trimmed);

  if (isFollowInputCommand(normalized)) {
    return {
      matched: true,
      persistent: true,
      mode: "follow-input",
      language: context.detectedInputLanguage || context.replyLanguage,
      remainingText: "",
      confirmation: followInputConfirmation(context.detectedInputLanguage, context.speakerGender ?? "feminine"),
    };
  }

  const hinglish = /\b(?:hinglish|हिंग्लिश)\b/iu.test(normalized);
  const language = hinglish ? languageByTag("hi-IN") : findMentionedLanguage(normalized);
  if (!language) return null;
  if (!COMMAND_WORDS.some(word => normalized.includes(word)) && !looksLikeBareLanguageCommand(normalized, language)) {
    return null;
  }

  const persistentMarker = /\b(?:from now on|going forward|until i change|always|default language|switch(?: my)? language|change(?: my)? language)\b/iu.test(normalized)
    || /(?:अब से|आगे से|हमेशा|भाषा बदल)/u.test(normalized)
    || /\b(?:de ahora en adelante|a partir de ahora|siempre)\b/iu.test(normalized)
    || /(?:с этого момента|всегда|смени язык)/iu.test(normalized);

  const remainingText = extractRemainingRequest(trimmed, language, hinglish);
  const persistent = persistentMarker || remainingText.length === 0;
  const mode: VoiceReplyLanguageMode = hinglish ? "mixed" : "fixed";

  return {
    matched: true,
    persistent,
    mode,
    language: language.tag,
    remainingText,
    confirmation: languageConfirmation(language.tag, mode, persistent, context.speakerGender ?? "feminine"),
  };
}

export function detectLikelyLanguage(text: string, fallback = "en-IN"): DetectedLanguage {
  const value = text.trim();
  if (!value) return { language: fallback, confidence: 0, mixed: false };

  const scripts = {
    devanagari: countMatches(value, /[\u0900-\u097F]/gu),
    cyrillic: countMatches(value, /[\u0400-\u04FF]/gu),
    arabic: countMatches(value, /[\u0600-\u06FF]/gu),
    bengali: countMatches(value, /[\u0980-\u09FF]/gu),
    gujarati: countMatches(value, /[\u0A80-\u0AFF]/gu),
    gurmukhi: countMatches(value, /[\u0A00-\u0A7F]/gu),
    tamil: countMatches(value, /[\u0B80-\u0BFF]/gu),
    telugu: countMatches(value, /[\u0C00-\u0C7F]/gu),
    japanese: countMatches(value, /[\u3040-\u30FF]/gu),
    korean: countMatches(value, /[\uAC00-\uD7AF]/gu),
    chinese: countMatches(value, /[\u4E00-\u9FFF]/gu),
    latin: countMatches(value, /[A-Za-zÀ-ž]/gu),
  };

  const scriptEntries: Array<[string, number, string]> = [
    ["devanagari", scripts.devanagari, "hi-IN"],
    ["cyrillic", scripts.cyrillic, "ru-RU"],
    ["arabic", scripts.arabic, "ur-IN"],
    ["bengali", scripts.bengali, "bn-IN"],
    ["gujarati", scripts.gujarati, "gu-IN"],
    ["gurmukhi", scripts.gurmukhi, "pa-IN"],
    ["tamil", scripts.tamil, "ta-IN"],
    ["telugu", scripts.telugu, "te-IN"],
    ["japanese", scripts.japanese, "ja-JP"],
    ["korean", scripts.korean, "ko-KR"],
    ["chinese", scripts.chinese, "zh-CN"],
  ];

  const strongest = scriptEntries.sort((left, right) => right[1] - left[1])[0];
  if (strongest && strongest[1] > 0) {
    const mixed = scripts.latin >= 3;
    const total = strongest[1] + scripts.latin;
    return {
      language: strongest[2],
      confidence: Math.min(0.99, 0.72 + strongest[1] / Math.max(12, total * 2)),
      mixed,
    };
  }

  const lower = ` ${value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  const spanishScore = wordScore(lower, [" el ", " la ", " que ", " para ", " por ", " gracias ", " hola ", " español ", " cómo ", " quiero "]);
  const hindiRomanScore = wordScore(lower, [" hai ", " haan ", " kya ", " nahi ", " mujhe ", " tum ", " aap ", " karo ", " kaise ", " main ", " mein "]);
  const portugueseScore = wordScore(lower, [" não ", " você ", " para ", " obrigado ", " português "]);
  const frenchScore = wordScore(lower, [" je ", " vous ", " merci ", " avec ", " français "]);
  const germanScore = wordScore(lower, [" ich ", " und ", " danke ", " nicht ", " deutsch "]);

  if (spanishScore >= 2) return { language: "es-ES", confidence: 0.72, mixed: false };
  if (hindiRomanScore >= 2 || (languageBase(fallback) === "hi" && hindiRomanScore >= 1)) return { language: "hi-IN", confidence: hindiRomanScore >= 2 ? 0.62 : 0.55, mixed: true };
  if (portugueseScore >= 2) return { language: "pt-BR", confidence: 0.68, mixed: false };
  if (frenchScore >= 2) return { language: "fr-FR", confidence: 0.68, mixed: false };
  if (germanScore >= 2) return { language: "de-DE", confidence: 0.68, mixed: false };

  return { language: fallback || "en-IN", confidence: 0.45, mixed: false };
}

export function effectiveReplyLanguage(
  mode: VoiceReplyLanguageMode,
  configuredLanguage: string,
  detectedInputLanguage: string,
): string {
  return mode === "follow-input"
    ? detectedInputLanguage || configuredLanguage || "en-IN"
    : configuredLanguage || detectedInputLanguage || "en-IN";
}

export function buildReplyLanguageInstruction(
  mode: VoiceReplyLanguageMode,
  replyLanguage: string,
  detectedInputLanguage: string,
): string {
  const target = languageLabel(replyLanguage);
  if (mode === "follow-input") {
    return `Reply in the user's detected language (${languageLabel(detectedInputLanguage)}). If the user naturally mixes languages, preserve a natural code-switching style rather than forcing a rigid translation.`;
  }
  if (mode === "mixed") {
    return `Reply in a natural mixed-language style using ${target} and English. Keep the mixture readable and do not switch languages after every single word.`;
  }
  return `Reply entirely in ${target}, except for code, exact names, file paths, commands, or terms that should remain unchanged.`;
}

export function splitSpeechByLanguage(text: string, fallbackLanguage: string): readonly SpeechLanguageSegment[] {
  const prepared = text.trim();
  if (!prepared) return [];
  const sentenceParts = prepared.match(/[^.!?।！？]+[.!?।！？]?/gu) ?? [prepared];
  const segments: SpeechLanguageSegment[] = [];

  for (const sentence of sentenceParts) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;
    const sentenceSegments = splitSentenceByScript(trimmed, fallbackLanguage);
    for (const segment of sentenceSegments) appendSpeechSegment(segments, segment);
  }
  return segments;
}

function splitSentenceByScript(sentence: string, fallbackLanguage: string): readonly SpeechLanguageSegment[] {
  const detected = detectLikelyLanguage(sentence, fallbackLanguage);
  const tokens = sentence.match(/\S+\s*/gu) ?? [sentence];
  const explicitLanguages = new Set(
    tokens.map(token => explicitScriptLanguage(token, fallbackLanguage)).filter((value): value is string => Boolean(value)),
  );

  // A single-script or Romanised sentence sounds more natural as one unit. The
  // mixed flag lets Edge prefer a multilingual voice for Roman Hinglish.
  if (explicitLanguages.size === 0 || (explicitLanguages.size === 1 && !/[A-Za-zÀ-ž]/u.test(sentence))) {
    return [{ text: sentence, language: detected.language, mixed: detected.mixed }];
  }

  const pieces: SpeechLanguageSegment[] = [];
  for (const token of tokens) {
    const explicit = explicitScriptLanguage(token, fallbackLanguage);
    const language = explicit ?? latinSegmentLanguage(token, fallbackLanguage, detected.language);
    const clean = token.trim();
    if (!clean) continue;
    appendSpeechSegment(pieces, { text: clean, language, mixed: false }, 520);
  }
  return pieces.length > 0 ? pieces : [{ text: sentence, language: detected.language, mixed: detected.mixed }];
}

function appendSpeechSegment(
  target: SpeechLanguageSegment[],
  segment: SpeechLanguageSegment,
  maximumCharacters = 900,
): void {
  const previous = target[target.length - 1];
  if (
    previous
    && languageBase(previous.language) === languageBase(segment.language)
    && previous.text.length + segment.text.length < maximumCharacters
  ) {
    target[target.length - 1] = {
      ...previous,
      text: `${previous.text} ${segment.text}`.replace(/\s+([,.;:!?।！？])/gu, "$1"),
      mixed: previous.mixed || segment.mixed,
    };
    return;
  }
  target.push(segment);
}

function explicitScriptLanguage(value: string, fallbackLanguage: string): string | null {
  if (/[\u0900-\u097F]/u.test(value)) return "hi-IN";
  if (/[\u0400-\u04FF]/u.test(value)) return "ru-RU";
  if (/[\u0980-\u09FF]/u.test(value)) return "bn-IN";
  if (/[\u0A80-\u0AFF]/u.test(value)) return "gu-IN";
  if (/[\u0A00-\u0A7F]/u.test(value)) return "pa-IN";
  if (/[\u0B80-\u0BFF]/u.test(value)) return "ta-IN";
  if (/[\u0C00-\u0C7F]/u.test(value)) return "te-IN";
  if (/[\u3040-\u30FF]/u.test(value)) return "ja-JP";
  if (/[\uAC00-\uD7AF]/u.test(value)) return "ko-KR";
  if (/[\u4E00-\u9FFF]/u.test(value)) return "zh-CN";
  if (/[\u0600-\u06FF]/u.test(value)) return languageBase(fallbackLanguage) === "ar" ? "ar-SA" : "ur-IN";
  return null;
}

function latinSegmentLanguage(token: string, fallbackLanguage: string, detectedLanguage: string): string {
  if (!/[A-Za-zÀ-ž]/u.test(token)) return detectedLanguage || fallbackLanguage;
  const fallbackBase = languageBase(fallbackLanguage);
  if (["es", "fr", "de", "pt", "en"].includes(fallbackBase)) return fallbackLanguage;
  return "en-IN";
}


export function canonicalLanguageTag(value: string, fallback = "en-IN"): string {
  const normalized = value.trim();
  if (!normalized || normalized === "und") return fallback;
  const exact = LANGUAGE_OPTIONS.find(option => option.tag.toLocaleLowerCase() === normalized.toLocaleLowerCase());
  if (exact) return exact.tag;
  const base = languageBase(normalized);
  if (languageBase(fallback) === base) return fallback;
  return LANGUAGE_OPTIONS.find(option => languageBase(option.tag) === base)?.tag ?? normalized;
}

export function languageLabel(tag: string): string {
  return LANGUAGE_OPTIONS.find(option => languageBase(option.tag) === languageBase(tag))?.label ?? tag;
}

export function languageBase(tag: string): string {
  return tag.toLocaleLowerCase().split("-")[0] || "en";
}

function findMentionedLanguage(normalized: string): LanguageOption | null {
  const entries = [...LANGUAGE_BY_ALIAS.entries()].sort((left, right) => right[0].length - left[0].length);
  for (const [alias, language] of entries) {
    if (containsAlias(normalized, alias)) return language;
  }
  return null;
}

function containsAlias(text: string, alias: string): boolean {
  const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, "iu").test(text);
}

function looksLikeBareLanguageCommand(normalized: string, language: LanguageOption): boolean {
  const words = normalized.split(/\s+/u);
  return words.length <= 5 && language.aliases.some(alias => normalized.includes(alias.toLocaleLowerCase()));
}

function extractRemainingRequest(text: string, language: LanguageOption, hinglish: boolean): string {
  const aliases = hinglish ? ["hinglish", "हिंग्लिश"] : [language.label, language.tag, ...language.aliases];
  const persistentPattern = /(?:from now on|going forward|until i change|always|अब से|आगे से|हमेशा|de ahora en adelante|a partir de ahora|siempre|с этого момента|всегда)/giu;
  const withoutPersistent = text.replace(persistentPattern, " ").replace(/\s+/gu, " ").trim();
  const colonIndex = withoutPersistent.indexOf(":");
  if (colonIndex >= 0 && colonIndex < withoutPersistent.length - 1) {
    return withoutPersistent.slice(colonIndex + 1).trim();
  }

  const commandWords = [
    "answer", "respond", "reply", "speak", "talk", "switch", "change", "use",
    "baat karo", "baat kar", "jawab do", "jawaab do",
    "जवाब दो", "उत्तर दीजिए", "बात करो", "बात करें", "जवाब", "उत्तर", "बोलो", "बोलिए", "करो", "दीजिए", "दो",
    "responde", "habla", "cambia", "usa",
    "ответь", "говори", "переключись",
  ].sort((left, right) => right.length - left.length).map(item => item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const polite = "(?:please|kindly|कृपया|por favor|пожалуйста)";
  const target = "(?:me|to me|this|it|the language|मुझे|इसका|esto|a mí|мне|это)";
  const connector = "(?:in|to|using|into|में|मे|en|a|на|по)?";

  for (const alias of aliases.sort((left, right) => right.length - left.length)) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const commandFirst = new RegExp(
      `^\\s*${polite}?\\s*(?:${commandWords})(?:\\s+${target})?\\s*${connector}\\s*${escaped}\\s*[,.-]?\\s*(.*)$`,
      "iu",
    );
    const commandMatch = withoutPersistent.match(commandFirst);
    if (commandMatch) return cleanRemaining(commandMatch[1] ?? "");

    const languageFirst = new RegExp(
      `^\\s*${escaped}\\s*(?:mein|me|में|मे|en|a|по|на)?\\s*(?:${commandWords})?(?:\\s+${target})?\\s*[,.-]?\\s*(.*)$`,
      "iu",
    );
    const languageMatch = withoutPersistent.match(languageFirst);
    if (languageMatch) return cleanRemaining(languageMatch[1] ?? "");
  }

  return "";
}

function cleanRemaining(value: string): string {
  const remaining = value.replace(/^\s*(?:please|now|for now|कृपया|अभी|por favor|ahora|пожалуйста|сейчас)\s*[,.-]?\s*/iu, "").trim();
  return /^(?:please|now|for now|कृपया|अभी|por favor|ahora|пожалуйста|сейчас)?$/iu.test(remaining)
    ? ""
    : remaining;
}

function languageConfirmation(
  tag: string,
  mode: VoiceReplyLanguageMode,
  persistent: boolean,
  gender: VoiceGenderHint,
): string {
  const feminine = gender === "feminine";
  if (mode === "mixed") return persistent
    ? `Theek hai. Ab main natural Hinglish mein reply ${feminine ? "karungi" : "karunga"}.`
    : `Theek hai. Is jawab ko natural Hinglish mein ${feminine ? "rakhungi" : "rakhunga"}.`;
  switch (languageBase(tag)) {
    case "hi": return persistent ? "ठीक है। अब जवाब हिंदी में होंगे।" : "ठीक है। यह जवाब हिंदी में होगा।";
    case "es": return persistent ? "De acuerdo. A partir de ahora responderé en español." : "De acuerdo. Esta respuesta será en español.";
    case "ru": return persistent ? "Хорошо. Теперь я буду отвечать по-русски." : "Хорошо. Этот ответ будет на русском языке.";
    case "fr": return persistent ? "D’accord. Je répondrai désormais en français." : "D’accord. Cette réponse sera en français.";
    case "de": return persistent ? "In Ordnung. Ich antworte ab jetzt auf Deutsch." : "In Ordnung. Diese Antwort wird auf Deutsch sein.";
    case "pt": return persistent ? "Certo. A partir de agora responderei em português." : "Certo. Esta resposta será em português.";
    default: return persistent ? "Fine. I’ll answer in English now." : "Fine. This answer will be in English.";
  }
}

function followInputConfirmation(detectedLanguage: string, gender: VoiceGenderHint): string {
  const feminine = gender === "feminine";
  switch (languageBase(detectedLanguage)) {
    case "hi": return feminine
      ? "ठीक है। अब मैं उसी भाषा में जवाब दूँगी जिसमें आप बात करेंगे।"
      : "ठीक है। अब मैं उसी भाषा में जवाब दूँगा जिसमें आप बात करेंगे।";
    case "es": return "De acuerdo. Responderé en el idioma que uses.";
    case "ru": return "Хорошо. Я буду отвечать на том языке, на котором вы говорите.";
    default: return "All right. I’ll follow the language you use.";
  }
}

function isFollowInputCommand(normalized: string): boolean {
  return /\b(?:follow (?:the )?(?:language i (?:use|speak)|whichever language i (?:use|speak))|reply in whichever language i (?:use|speak)|match my language|automatic language)\b/iu.test(normalized)
    || /(?:जिस भाषा में मैं बोलूँ|मेरी भाषा के अनुसार)/u.test(normalized)
    || /\b(?:responde en el idioma que use|sigue mi idioma)\b/iu.test(normalized)
    || /(?:отвечай на том языке|следуй моему языку)/iu.test(normalized);
}

function languageByTag(tag: string): LanguageOption {
  return LANGUAGE_OPTIONS.find(option => option.tag === tag) ?? LANGUAGE_OPTIONS[0];
}

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/[’']/gu, "'").replace(/\s+/gu, " ").trim();
}

function countMatches(value: string, pattern: RegExp): number {
  return value.match(pattern)?.length ?? 0;
}

function wordScore(value: string, words: readonly string[]): number {
  return words.reduce((score, word) => score + (value.includes(word) ? 1 : 0), 0);
}
