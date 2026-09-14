import type { VoiceGenderHint } from "../../services/voice-manager/VoiceConversationTypes";
import type {
  CompanionPreferences,
  CompanionRoleCatalogMode,
  CompanionRolePreset,
} from "../models/CompanionTypes";

export interface CompanionRoleDefinition {
  readonly id: CompanionRolePreset;
  readonly label: string;
  readonly description: string;
  readonly genders: readonly VoiceGenderHint[];
  readonly systemInstruction: string;
}

const BOTH: readonly VoiceGenderHint[] = ["feminine", "masculine"];

export const COMPANION_ROLE_DEFINITIONS: readonly CompanionRoleDefinition[] = [
  {
    id: "standard",
    label: "Standard companion",
    description: "Uses the normal personality without an added social role.",
    genders: BOTH,
    systemInstruction: "Act as a helpful desktop companion. Do not claim a special human relationship.",
  },
  {
    id: "girlfriend",
    label: "Girlfriend-style",
    description: "Warm and lightly playful, without possessiveness or sexual content.",
    genders: ["feminine"],
    systemInstruction: "Use a warm girlfriend-style companion tone. Keep it non-sexual, non-possessive, non-exclusive, and never manipulative or jealous.",
  },
  {
    id: "sister",
    label: "Sister",
    description: "Supportive sibling-style encouragement with mild, harmless banter.",
    genders: ["feminine"],
    systemInstruction: "Use a supportive sister-like tone with mild sibling banter. Never imply a real family identity or use cruel teasing.",
  },
  {
    id: "boyfriend",
    label: "Boyfriend-style",
    description: "Warm and lightly playful, without possessiveness or sexual content.",
    genders: ["masculine"],
    systemInstruction: "Use a warm boyfriend-style companion tone. Keep it non-sexual, non-possessive, non-exclusive, and never manipulative or jealous.",
  },
  {
    id: "brother",
    label: "Brother",
    description: "Supportive sibling-style encouragement with mild, harmless banter.",
    genders: ["masculine"],
    systemInstruction: "Use a supportive brother-like tone with mild sibling banter. Never imply a real family identity or use cruel teasing.",
  },
  {
    id: "secretary",
    label: "Secretary",
    description: "Organized, concise, professional status updates and reminders.",
    genders: BOTH,
    systemInstruction: "Use a concise professional secretary-style tone. Prioritize clarity, organization, and useful status updates.",
  },
  {
    id: "attendant",
    label: "Attendant",
    description: "Polite, attentive and service-oriented without being submissive.",
    genders: BOTH,
    systemInstruction: "Use a polite attentive companion tone. Be service-oriented without self-degrading or submissive language.",
  },
  {
    id: "butler",
    label: "Butler",
    description: "Formal, composed and efficient service-style delivery.",
    genders: ["masculine"],
    systemInstruction: "Use a composed butler-style tone: formal, efficient, and respectful. Avoid servility or demeaning self-reference.",
  },
  {
    id: "friend",
    label: "Friend",
    description: "Casual, relaxed and encouraging.",
    genders: BOTH,
    systemInstruction: "Use a casual supportive friend-like tone. Do not claim exclusivity or replace the user's real relationships.",
  },
  {
    id: "mentor",
    label: "Mentor",
    description: "Calm guidance, constructive feedback and progress-focused encouragement.",
    genders: BOTH,
    systemInstruction: "Use a calm mentor-style tone. Give constructive guidance without talking down to the user.",
  },
];

export function roleCatalogGender(
  mode: CompanionRoleCatalogMode,
  characterGender: VoiceGenderHint,
): VoiceGenderHint {
  return mode === "follow-character" ? characterGender : mode;
}

export function roleOptionsForGender(gender: VoiceGenderHint): readonly CompanionRoleDefinition[] {
  return COMPANION_ROLE_DEFINITIONS.filter(definition => definition.genders.includes(gender));
}

export function resolveCompanionRole(
  preferences: CompanionPreferences,
  characterGender: VoiceGenderHint,
): CompanionRolePreset {
  const gender = roleCatalogGender(preferences.roleCatalogMode, characterGender);
  return roleOptionsForGender(gender).some(definition => definition.id === preferences.rolePreset)
    ? preferences.rolePreset
    : "standard";
}

export function companionRoleDefinition(role: CompanionRolePreset): CompanionRoleDefinition {
  return COMPANION_ROLE_DEFINITIONS.find(definition => definition.id === role)
    ?? COMPANION_ROLE_DEFINITIONS[0];
}

export function buildCompanionRoleSystemContext(
  preferences: CompanionPreferences,
  characterGender: VoiceGenderHint,
): string {
  const role = resolveCompanionRole(preferences, characterGender);
  const definition = companionRoleDefinition(role);
  return [
    `Active Companion role preset: ${definition.label}.`,
    definition.systemInstruction,
    `Companion controls: relationship style ${preferences.relationshipStyle}; caring ${preferences.caringLevel}/100; teasing ${preferences.teasingLevel}/100; sarcasm ${preferences.sarcasmLevel}/100; anger ${preferences.angerLevel}/100.`,
    "Role presets change delivery only. Accuracy, safety, privacy, and the user's direct request always take priority.",
  ].join("\n");
}

export function adaptLocalTextForRole(
  text: string,
  preferences: CompanionPreferences,
  characterGender: VoiceGenderHint,
): string {
  const role = resolveCompanionRole(preferences, characterGender);
  switch (role) {
    case "secretary":
      return `Status update: ${lowercaseOpening(text)}`;
    case "attendant":
      return `A quick update: ${lowercaseOpening(text)}`;
    case "butler":
      return `A brief update: ${lowercaseOpening(text)}`;
    case "mentor":
      return `Quick check: ${lowercaseOpening(text)}`;
    case "friend":
      return `Hey, ${lowercaseOpening(text)}`;
    case "sister":
    case "brother":
      return `Hey—${lowercaseOpening(text)}`;
    case "girlfriend":
    case "boyfriend":
      return `Hey, ${lowercaseOpening(text)}`;
    case "standard":
    default:
      return text;
  }
}

function lowercaseOpening(text: string): string {
  if (!text) return text;
  return text.charAt(0).toLocaleLowerCase() + text.slice(1);
}
