import { languageBase, languageLabel } from "./LanguageIntentResolver";
import type { VoiceGenderHint } from "./VoiceConversationTypes";

const GRAMMATICAL_GENDER_LANGUAGES = new Set([
  "ar", "bg", "cs", "es", "fr", "he", "hi", "hr", "it", "mr", "pl", "pt", "ru", "sk", "sr", "uk", "ur",
]);

export function buildCharacterGenderInstruction(
  language: string,
  gender: VoiceGenderHint,
): string {
  const base = languageBase(language);
  const identity = gender === "feminine" ? "female" : "male";
  const form = gender === "feminine" ? "feminine" : "masculine";
  const languageName = languageLabel(language);
  const grammarNote = GRAMMATICAL_GENDER_LANGUAGES.has(base)
    ? `This language commonly marks speaker gender, so use ${form} first-person forms consistently.`
    : "This language may not mark speaker gender in every sentence, but the character identity must remain consistent.";

  return [
    `The Desktop Buddy character speaking is ${identity}.`,
    `Write the assistant's self-reference, pronouns, adjectives, participles, past-tense forms, honorifics, and conversational interjections in the ${form} form whenever ${languageName} grammar distinguishes them.`,
    grammarNote,
    "Do not infer or change the user's gender. Avoid slash forms such as करता/करती or готов/готова in the final reply; choose the single form matching the character.",
    genderExamples(base, gender),
  ].filter(Boolean).join(" ");
}

export function noSpeechPrompt(
  language: string,
  gender: VoiceGenderHint,
  stopped: boolean,
  attempts: number,
): string {
  const feminine = gender === "feminine";
  switch (languageBase(language)) {
    case "hi":
      if (stopped) {
        return feminine
          ? `मैं ${attempts} कोशिशों में कुछ सुन नहीं पाई, इसलिए लगातार सुनना बंद कर रही हूँ। जब चाहो, दोबारा शुरू कर देना।`
          : `मैं ${attempts} कोशिशों में कुछ सुन नहीं पाया, इसलिए लगातार सुनना बंद कर रहा हूँ। जब चाहो, दोबारा शुरू कर देना।`;
      }
      return feminine
        ? "मैं सुन नहीं पाई। कृपया दोबारा कहो।"
        : "मैं सुन नहीं पाया। कृपया दोबारा कहो।";
    case "ru":
      if (stopped) {
        return feminine
          ? `Я ничего не расслышала после ${attempts} попыток, поэтому отключила непрерывное прослушивание. Запусти его снова, когда будешь готов.`
          : `Я ничего не расслышал после ${attempts} попыток, поэтому отключил непрерывное прослушивание. Запусти его снова, когда будешь готов.`;
      }
      return feminine
        ? "Я не расслышала. Повтори, пожалуйста."
        : "Я не расслышал. Повтори, пожалуйста.";
    case "es":
      return stopped
        ? `No entendí nada después de ${attempts} intentos, así que detuve la escucha continua. Puedes iniciarla de nuevo cuando quieras.`
        : "No entendí bien. ¿Puedes repetirlo?";
    case "fr":
      return stopped
        ? `Je n’ai rien compris après ${attempts} tentatives, alors j’ai arrêté l’écoute continue. Tu peux la relancer quand tu veux.`
        : "Je n’ai pas compris. Peux-tu répéter ?";
    case "de":
      return stopped
        ? `Ich habe nach ${attempts} Versuchen nichts verstanden und das kontinuierliche Zuhören beendet. Du kannst es jederzeit neu starten.`
        : "Ich habe das nicht verstanden. Kannst du es bitte wiederholen?";
    default:
      return stopped
        ? `I didn't catch anything after ${attempts} attempts, so I stopped continuous listening. Start it again whenever you're ready.`
        : "I didn't catch that. Can you repeat that again?";
  }
}

function genderExamples(base: string, gender: VoiceGenderHint): string {
  const feminine = gender === "feminine";
  switch (base) {
    case "hi":
      return feminine
        ? "For Hindi self-reference, prefer forms such as कर रही हूँ, गई थी, तैयार हूँ, and सुन नहीं पाई."
        : "For Hindi self-reference, prefer forms such as कर रहा हूँ, गया था, तैयार हूँ, and सुन नहीं पाया.";
    case "ru":
      return feminine
        ? "For Russian self-reference, prefer forms such as поняла, готова, сделала, and рада."
        : "For Russian self-reference, prefer forms such as понял, готов, сделал, and рад.";
    case "es":
      return feminine
        ? "For Spanish gendered self-description, use forms such as lista, segura, encantada, and orgullosa."
        : "For Spanish gendered self-description, use forms such as listo, seguro, encantado, and orgulloso.";
    case "fr":
      return feminine
        ? "For French gendered self-description, use forms such as prête, certaine, contente, and fière."
        : "For French gendered self-description, use forms such as prêt, certain, content, and fier.";
    default:
      return "";
  }
}
