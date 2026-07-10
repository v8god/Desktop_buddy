import { CONVERSATION_PRESETS } from "../../config/ConversationPresets";
import { languageBase } from "./LanguageIntentResolver";
import type { VoiceAgentResponse, VoiceGenderHint } from "./VoiceConversationTypes";

export function matchConversationPreset(
  text: string,
  casualStopCommandsEnabled: boolean,
  replyLanguage = "en-IN",
  characterGender: VoiceGenderHint = "feminine",
): VoiceAgentResponse | null {
  const normalized = normalizePresetText(text);
  if (!normalized || normalized.split(" ").length > 12) return null;

  if (isExplicitComputerShutdown(normalized)) {
    return {
      text: localComputerControlWarning(replyLanguage, characterGender),
      source: "local-safety-preset",
      emotion: "focused",
    };
  }

  const forcedStopPresetId = detectCasualStopPresetId(text);
  const preset = forcedStopPresetId
    ? CONVERSATION_PRESETS.find(candidate => candidate.id === forcedStopPresetId)
    : CONVERSATION_PRESETS.find(candidate =>
        candidate.phrases.some(phrase => normalizePresetText(phrase) === normalized),
      );
  if (!preset) return null;

  const shouldEnd = preset.endCasualConversation === true && casualStopCommandsEnabled;
  const localized = localPresetResponse(preset.id, replyLanguage, preset.response, characterGender);
  return {
    text: preset.endCasualConversation && !casualStopCommandsEnabled
      ? localStopDisabledResponse(preset.id, replyLanguage, localized, characterGender)
      : localized,
    source: `local-preset:${preset.id}`,
    emotion: preset.emotion,
    conversationAction: shouldEnd ? "end-casual-session" : undefined,
    presetId: preset.id,
  };
}


export type CasualStopPresetId = "goodbye" | "sleep" | "stop-talking";

/**
 * Recognises short standalone requests that should end continuous casual
 * listening. This is deliberately evaluated before provider routing so an AI
 * response cannot accidentally keep the microphone session alive.
 */
export function detectCasualStopPresetId(text: string): CasualStopPresetId | null {
  const normalized = stripCasualFillers(normalizePresetText(text));
  if (!normalized || normalized.split(" ").length > 12 || isExplicitComputerShutdown(normalized)) return null;

  const goodbye = [
    /^(?:bye|bye bye|good bye|goodbye|see you|see you later|talk to you later)$/u,
    /^(?:अलविदा|फिर मिलेंगे|चलो बाय)$/u,
    /^(?:adios|hasta luego)$/u,
    /^(?:пока|до свидания)$/u,
  ];
  if (goodbye.some(pattern => pattern.test(normalized))) return "goodbye";

  const sleep = [
    /^(?:go to sleep|sleep now|good night|goodnight|you can sleep|take a nap)$/u,
    /^(?:सो जाओ|अब सो जाओ|शुभ रात्रि)$/u,
    /^(?:buenas noches|duerme)$/u,
    /^(?:спокойной ночи|иди спать)$/u,
  ];
  if (sleep.some(pattern => pattern.test(normalized))) return "sleep";

  const stopTalking = [
    /^(?:shut up|stop talking|stop listening|be quiet|quiet|shut down|shutdown|stop now|turn off casual mode)$/u,
    /^(?:चुप हो जाओ|बात बंद करो|सुनना बंद करो)$/u,
    /^(?:callate|deja de hablar|deja de escuchar)$/u,
    /^(?:замолчи|перестань говорить|перестань слушать)$/u,
  ];
  return stopTalking.some(pattern => pattern.test(normalized)) ? "stop-talking" : null;
}

function stripCasualFillers(value: string): string {
  let next = value;
  const leading = /^(?:(?:okay|ok|alright|well|please|hey|buddy|desktop buddy|thanks|thank you|ठीक है|अच्छा|कृपया|por favor|bueno|ладно|пожалуйста)\s+)+/u;
  const trailing = /(?:\s+(?:okay|ok|alright|please|now|for now|thanks|thank you|ठीक है|अभी|कृपया|por favor|ahora|пожалуйста|сейчас))+$/u;
  next = next.replace(leading, "").replace(trailing, "").trim();
  return next;
}

function normalizePresetText(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isExplicitComputerShutdown(normalized: string): boolean {
  return /\b(?:shut down|shutdown|turn off|power off)\s+(?:my\s+|the\s+)?(?:computer|pc|laptop|windows|system|machine)\b/iu.test(normalized)
    || /\bshut\s+(?:my\s+|the\s+)?(?:computer|pc|laptop|windows|system|machine)\s+down\b/iu.test(normalized)
    || /(?:कंप्यूटर|पीसी|लैपटॉप).*(?:बंद|शटडाउन)/u.test(normalized)
    || /(?:apaga|apagar).*(?:ordenador|computadora|pc)/iu.test(normalized)
    || /(?:выключи|отключи).*(?:компьютер|ноутбук|пк)/iu.test(normalized);
}

function localPresetResponse(
  id: string,
  language: string,
  fallback: string,
  gender: VoiceGenderHint,
): string {
  const base = languageBase(language);
  const feminine = gender === "feminine";
  const translations: Record<string, Record<string, string>> = {
    "love-you": {
      hi: "हूँह। यह बात इतनी आसानी से मत कहा करो... लेकिन सुनकर बुरा भी नहीं लगा।",
      es: "Hmph. Lo dices con demasiada facilidad... aunque no me desagrada escucharlo.",
      ru: "Хм. Ты слишком легко это говоришь... но мне не совсем неприятно это слышать.",
    },
    thanks: {
      hi: "कोई बात नहीं। अब इतना खुश होने की जरूरत नहीं है।",
      es: "De nada. Intenta no parecer tan satisfecho contigo mismo.",
      ru: "Пожалуйста. Только не выгляди слишком довольным собой.",
    },
    goodbye: {
      hi: feminine
        ? "ठीक है। अभी के लिए सुनना बंद कर रही हूँ। जरूरत हो तो वापस आ जाना।"
        : "ठीक है। अभी के लिए सुनना बंद कर रहा हूँ। जरूरत हो तो वापस आ जाना।",
      es: "Bien. Dejaré de escuchar por ahora. Vuelve cuando me necesites.",
      ru: "Ладно. Пока перестану слушать. Возвращайся, когда понадоблюсь.",
    },
    sleep: {
      hi: feminine
        ? "आखिरकार थोड़ी शांति। अभी सामान्य बातचीत बंद कर रही हूँ।"
        : "आखिरकार थोड़ी शांति। अभी सामान्य बातचीत बंद कर रहा हूँ।",
      es: "Por fin, un poco de paz. Detendré la conversación casual por ahora.",
      ru: "Наконец-то немного тишины. Я остановлю обычный разговор.",
    },
    "stop-talking": {
      hi: "च्छ। ठीक है। जब तक तुम दोबारा शुरू नहीं करोगे, सामान्य बातचीत बंद रहेगी।",
      es: "Tch. Bien. La conversación casual quedará desactivada hasta que la inicies otra vez.",
      ru: "Тц. Ладно. Обычный разговор выключен, пока ты не запустишь его снова.",
    },
  };
  return translations[id]?.[base] ?? fallback;
}

function localStopDisabledResponse(
  id: string,
  language: string,
  localized: string,
  gender: VoiceGenderHint,
): string {
  const feminine = gender === "feminine";
  switch (languageBase(language)) {
    case "hi": return id === "goodbye" || id === "sleep" || id === "stop-talking"
      ? feminine
        ? "मैं सुनती रहूँगी क्योंकि सामान्य बातचीत बंद करने वाले वॉइस कमांड निष्क्रिय हैं।"
        : "मैं सुनता रहूँगा क्योंकि सामान्य बातचीत बंद करने वाले वॉइस कमांड निष्क्रिय हैं।"
      : localized;
    case "es": return id === "goodbye" || id === "sleep" || id === "stop-talking"
      ? "Seguiré escuchando porque los comandos de voz para terminar la conversación casual están desactivados."
      : localized;
    case "ru": return id === "goodbye" || id === "sleep" || id === "stop-talking"
      ? "Я продолжу слушать, потому что голосовые команды завершения обычного разговора отключены."
      : localized;
    default: return id === "goodbye" || id === "sleep" || id === "stop-talking"
      ? "I'm still listening because casual stop commands are disabled."
      : localized;
  }
}

function localComputerControlWarning(language: string, gender: VoiceGenderHint): string {
  const feminine = gender === "feminine";
  switch (languageBase(language)) {
    case "hi": return feminine
      ? "मैं समझ गई कि आप कंप्यूटर बंद करना चाहते हैं। कंप्यूटर नियंत्रण अभी सक्षम नहीं है, इसलिए मैंने कोई कार्रवाई नहीं की।"
      : "मैं समझ गया कि आप कंप्यूटर बंद करना चाहते हैं। कंप्यूटर नियंत्रण अभी सक्षम नहीं है, इसलिए मैंने कोई कार्रवाई नहीं की।";
    case "es": return "Entendí que querías apagar el ordenador. El control del equipo aún no está habilitado, así que no hice nada.";
    case "ru": return feminine
      ? "Я поняла это как просьбу выключить компьютер. Управление компьютером пока не включено, поэтому я ничего не сделала."
      : "Я понял это как просьбу выключить компьютер. Управление компьютером пока не включено, поэтому я ничего не сделал.";
    default: return "I understood that as a request to shut down the computer. Computer control is not enabled yet, so I did not perform it.";
  }
}
