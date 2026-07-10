import type { VoiceGenderHint } from "../../services/voice-manager/VoiceConversationTypes";

export interface PersonalityTone {
  readonly confidence: number;
  readonly warmth: number;
  readonly flirtiness: number;
  readonly teasing: number;
  readonly strictness: number;
  readonly tsundere: number;
  readonly humor: number;
  readonly formality: number;
}

export interface PersonalityBehaviour {
  readonly correctUserWhenNecessary: boolean;
  readonly avoidConstantFlirting: boolean;
  readonly showConcernIndirectly: boolean;
  readonly admitUncertainty: boolean;
  readonly avoidFakeActions: boolean;
  readonly preferDirectAnswers: boolean;
}

export interface PersonalityProfile {
  readonly id: string;
  readonly displayName: string;
  readonly gender: VoiceGenderHint;
  readonly description: string;
  readonly tone: PersonalityTone;
  readonly behaviour: PersonalityBehaviour;
  readonly systemRules: readonly string[];
}

export interface PersonalitySnapshot {
  readonly initialized: boolean;
  readonly gender: VoiceGenderHint;
  readonly profile: PersonalityProfile;
  readonly source: "factory" | "custom";
  readonly error: string | null;
}

export type PersonalityListener = (snapshot: PersonalitySnapshot) => void;
