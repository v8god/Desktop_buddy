import { languageBase } from "./LanguageIntentResolver";
import type { EdgeVoiceDescriptor, VoiceGenderHint } from "./VoiceConversationTypes";

export interface EdgeVoiceResolution {
  readonly selectedVoiceId: string;
  readonly fallbackVoiceIds: readonly string[];
}

export function resolveEdgeVoice(
  voices: readonly EdgeVoiceDescriptor[],
  language: string,
  preferredGender: VoiceGenderHint,
  configuredVoiceId: string | null,
  configuredByLanguage: Readonly<Record<string, string>>,
  preferMultilingual = false,
): EdgeVoiceResolution | null {
  if (voices.length === 0) return null;
  const exactLanguage = normalizeLanguage(language);
  const base = languageBase(exactLanguage);
  const configuredForLanguage = configuredByLanguage[exactLanguage]
    ?? configuredByLanguage[base]
    ?? null;
  const candidates: EdgeVoiceDescriptor[] = [];

  if (preferMultilingual) {
    pushMany(candidates, voices.filter(voice => voice.multilingual === true && voice.genderHint === preferredGender));
  }
  pushByIdForGender(candidates, voices, configuredForLanguage, preferredGender);
  pushMany(candidates, voices.filter(voice =>
    normalizeLanguage(voice.language) === exactLanguage && voice.genderHint === preferredGender,
  ));
  pushMany(candidates, voices.filter(voice =>
    languageBase(voice.language) === base && voice.genderHint === preferredGender,
  ));
  if (configuredVoiceId) {
    const configuredGlobal = voices.find(voice => voice.id === configuredVoiceId);
    if (configuredGlobal && configuredGlobal.genderHint === preferredGender && (
      languageBase(configuredGlobal.language) === base || configuredGlobal.multilingual === true
    )) pushUnique(candidates, configuredGlobal);
  }
  pushMany(candidates, voices.filter(voice => voice.multilingual === true && voice.genderHint === preferredGender));
  // Never cross the selected character gender merely to obtain a voice. If a
  // matching voice is unavailable, return null so the controller can use a
  // separately configured fallback rather than making a female character speak
  // with a male voice (or the reverse).
  pushMany(candidates, voices.filter(voice => voice.genderHint === preferredGender));

  const [first, ...rest] = candidates;
  if (!first) return null;
  return {
    selectedVoiceId: first.id,
    fallbackVoiceIds: rest.slice(0, 5).map(voice => voice.id),
  };
}

export function voicesForLanguage(
  voices: readonly EdgeVoiceDescriptor[],
  language: string,
  gender: VoiceGenderHint,
): readonly EdgeVoiceDescriptor[] {
  const exact = normalizeLanguage(language);
  const base = languageBase(exact);
  return [...voices]
    .filter(voice => voice.genderHint === gender)
    .filter(voice => voiceLanguageScore(voice, exact, base) > 0)
    .sort((left, right) => {
      const leftScore = voiceLanguageScore(left, exact, base);
      const rightScore = voiceLanguageScore(right, exact, base);
      return rightScore - leftScore || left.label.localeCompare(right.label);
    });
}

export function normalizeLanguage(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "en-IN";
  const [base, region] = trimmed.split("-");
  return region ? `${base.toLocaleLowerCase()}-${region.toLocaleUpperCase()}` : base.toLocaleLowerCase();
}

function voiceLanguageScore(voice: EdgeVoiceDescriptor, exact: string, base: string): number {
  if (normalizeLanguage(voice.language) === exact) return 50;
  if (languageBase(voice.language) === base) return 35;
  if (voice.multilingual) return 20;
  return 0;
}

function pushByIdForGender(
  target: EdgeVoiceDescriptor[],
  voices: readonly EdgeVoiceDescriptor[],
  id: string | null,
  gender: VoiceGenderHint,
): void {
  if (!id) return;
  const match = voices.find(voice => voice.id === id && voice.genderHint === gender);
  if (match) pushUnique(target, match);
}

function pushMany(target: EdgeVoiceDescriptor[], values: readonly EdgeVoiceDescriptor[]): void {
  for (const value of values) pushUnique(target, value);
}

function pushUnique(target: EdgeVoiceDescriptor[], value: EdgeVoiceDescriptor): void {
  if (!target.some(candidate => candidate.id === value.id)) target.push(value);
}
