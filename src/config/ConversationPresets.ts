import type {
  VoiceGenderHint,
  VoiceResponseEmotion,
} from "../services/voice-manager/VoiceConversationTypes";

export interface ConversationPresetDefinition {
  readonly id: string;
  readonly phrases: readonly string[];
  readonly response: string;
  readonly emotion: VoiceResponseEmotion;
  readonly endCasualConversation?: boolean;
}

export interface ConversationGreetingDefinition {
  readonly id: string;
  readonly text: string;
  readonly emotion: VoiceResponseEmotion;
}

/**
 * Edit this file to change local greetings and exact fallback replies.
 * Exact, short utterances are answered locally. Compound utterances continue
 * to the configured AI with the matching local preset supplied as context.
 */
export const CONTINUOUS_CONVERSATION_GREETINGS: Readonly<Record<string, Readonly<Record<VoiceGenderHint, ConversationGreetingDefinition>>>> = {
  en: {
    feminine: { id: "continuous-greeting-feminine-en", text: "I'm listening. Go on.", emotion: "curious" },
    masculine: { id: "continuous-greeting-masculine-en", text: "I'm listening. Go ahead.", emotion: "curious" },
  },
  hi: {
    feminine: { id: "continuous-greeting-feminine-hi", text: "मैं सुन रही हूँ। बोलो।", emotion: "curious" },
    masculine: { id: "continuous-greeting-masculine-hi", text: "मैं सुन रहा हूँ। बोलो।", emotion: "curious" },
  },
  es: {
    feminine: { id: "continuous-greeting-feminine-es", text: "Estoy escuchando. Continúa.", emotion: "curious" },
    masculine: { id: "continuous-greeting-masculine-es", text: "Estoy escuchando. Continúa.", emotion: "curious" },
  },
  ru: {
    feminine: { id: "continuous-greeting-feminine-ru", text: "Я слушаю. Продолжай.", emotion: "curious" },
    masculine: { id: "continuous-greeting-masculine-ru", text: "Я слушаю. Продолжай.", emotion: "curious" },
  },
};

export function continuousConversationGreeting(
  language = "en",
  gender: VoiceGenderHint = "feminine",
): ConversationGreetingDefinition {
  const baseLanguage = language.toLocaleLowerCase().split("-")[0];
  return CONTINUOUS_CONVERSATION_GREETINGS[baseLanguage]?.[gender]
    ?? CONTINUOUS_CONVERSATION_GREETINGS.en[gender];
}

/**
 * Fast local replies checked before an AI provider is called.
 *
 * Matching is intentionally limited to short, standalone utterances. A longer
 * message such as "I love you, but help me debug this" is not swallowed by a
 * preset and continues to the configured AI provider.
 */
export const CONVERSATION_PRESETS: readonly ConversationPresetDefinition[] = [
  {
    id: "love-you",
    phrases: ["i love you", "love you", "i really love you", "मैं तुमसे प्यार करता हूँ", "मैं तुमसे प्यार करती हूँ", "मुझे तुमसे प्यार है", "mujhe tumse pyaar hai", "te quiero", "te amo", "я тебя люблю"],
    response: "Hmph. You say that rather easily... but I do not exactly dislike hearing it.",
    emotion: "loving",
  },
  {
    id: "thanks",
    phrases: ["thank you", "thanks", "thank you so much", "thanks a lot", "धन्यवाद", "शुक्रिया", "dhanyavad", "shukriya", "gracias", "muchas gracias", "спасибо"],
    response: "You're welcome. Try not to look too pleased with yourself.",
    emotion: "proud",
  },
  {
    id: "goodbye",
    phrases: ["bye", "bye bye", "goodbye", "see you", "see you later", "talk to you later", "thank you bye", "thanks bye", "अलविदा", "फिर मिलेंगे", "चलो बाय", "adiós", "adios", "hasta luego", "пока", "до свидания"],
    response: "Fine. I'll stop listening for now. Come back when you need me.",
    emotion: "neutral",
    endCasualConversation: true,
  },
  {
    id: "sleep",
    phrases: ["go to sleep", "sleep now", "good night", "goodnight", "you can sleep", "take a nap", "सो जाओ", "अब सो जाओ", "शुभ रात्रि", "buenas noches", "duerme", "спокойной ночи", "иди спать"],
    response: "Finally. A little peace and quiet. I'll stop the casual conversation now.",
    emotion: "sleepy",
    endCasualConversation: true,
  },
  {
    id: "stop-talking",
    phrases: ["shut up", "stop talking", "be quiet", "quiet", "shut down", "चुप हो जाओ", "बात बंद करो", "cállate", "callate", "deja de hablar", "замолчи", "перестань говорить"],
    response: "Tch. Fine. Casual conversation is off until you start it again.",
    emotion: "neutral",
    endCasualConversation: true,
  },
];
