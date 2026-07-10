import type {
  PersonalityBehaviour,
  PersonalityListener,
  PersonalityProfile,
  PersonalitySnapshot,
  PersonalityTone,
} from "../models/PersonalityTypes";
import type { VoiceGenderHint } from "../../services/voice-manager/VoiceConversationTypes";

const FEMALE_FACTORY_URL = new URL("../../config/personalities/female.default.json", import.meta.url).href;
const MALE_FACTORY_URL = new URL("../../config/personalities/male.default.json", import.meta.url).href;
const STORAGE_PREFIX = "desktop-buddy.personality.v1.";

const FALLBACK_TONE: PersonalityTone = {
  confidence: 0.8,
  warmth: 0.45,
  flirtiness: 0.25,
  teasing: 0.5,
  strictness: 0.6,
  tsundere: 0.65,
  humor: 0.35,
  formality: 0.3,
};

const FALLBACK_BEHAVIOUR: PersonalityBehaviour = {
  correctUserWhenNecessary: true,
  avoidConstantFlirting: true,
  showConcernIndirectly: true,
  admitUncertainty: true,
  avoidFakeActions: true,
  preferDirectAnswers: true,
};

export class PersonalityService {
  private readonly listeners = new Set<PersonalityListener>();
  private factoryProfiles = new Map<VoiceGenderHint, PersonalityProfile>();
  private snapshot: PersonalitySnapshot = {
    initialized: false,
    gender: "feminine",
    profile: fallbackProfile("feminine"),
    source: "factory",
    error: null,
  };

  getSnapshot(): PersonalitySnapshot {
    return this.snapshot;
  }

  subscribe(listener: PersonalityListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  async initialize(gender: VoiceGenderHint): Promise<PersonalitySnapshot> {
    await this.ensureFactories();
    return this.setGender(gender);
  }

  async setGender(gender: VoiceGenderHint): Promise<PersonalitySnapshot> {
    await this.ensureFactories();
    const custom = this.readCustom(gender);
    const profile = custom ?? this.factoryProfiles.get(gender) ?? fallbackProfile(gender);
    return this.replace({
      initialized: true,
      gender,
      profile,
      source: custom ? "custom" : "factory",
      error: null,
    });
  }

  async save(profile: PersonalityProfile): Promise<PersonalitySnapshot> {
    const validated = normalizeProfile(profile, this.snapshot.gender);
    localStorage.setItem(storageKey(validated.gender), JSON.stringify(validated));
    return this.replace({
      initialized: true,
      gender: validated.gender,
      profile: validated,
      source: "custom",
      error: null,
    });
  }

  async reset(gender = this.snapshot.gender): Promise<PersonalitySnapshot> {
    localStorage.removeItem(storageKey(gender));
    await this.ensureFactories();
    const profile = this.factoryProfiles.get(gender) ?? fallbackProfile(gender);
    return this.replace({ initialized: true, gender, profile, source: "factory", error: null });
  }

  buildSystemContext(profile = this.snapshot.profile): string {
    const tone = profile.tone;
    const scaled = (value: number) => `${Math.round(clamp(value) * 100)}%`;
    return [
      `Active Desktop Buddy personality: ${profile.displayName}.`,
      profile.description,
      `Tone levels: confidence ${scaled(tone.confidence)}, warmth ${scaled(tone.warmth)}, flirtiness ${scaled(tone.flirtiness)}, teasing ${scaled(tone.teasing)}, strictness ${scaled(tone.strictness)}, tsundere ${scaled(tone.tsundere)}, humor ${scaled(tone.humor)}, formality ${scaled(tone.formality)}.`,
      ...behaviourInstructions(profile.behaviour),
      ...profile.systemRules.map(rule => `- ${rule}`),
      "Personality changes style only. Accuracy, safety, user instructions, and actual tool results take priority.",
    ].join("\n");
  }

  private async ensureFactories(): Promise<void> {
    if (this.factoryProfiles.size === 2) return;
    const [female, male] = await Promise.all([
      loadFactory(FEMALE_FACTORY_URL, "feminine"),
      loadFactory(MALE_FACTORY_URL, "masculine"),
    ]);
    this.factoryProfiles.set("feminine", female);
    this.factoryProfiles.set("masculine", male);
  }

  private readCustom(gender: VoiceGenderHint): PersonalityProfile | null {
    try {
      const raw = localStorage.getItem(storageKey(gender));
      return raw ? normalizeProfile(JSON.parse(raw) as PersonalityProfile, gender) : null;
    } catch {
      return null;
    }
  }

  private replace(snapshot: PersonalitySnapshot): PersonalitySnapshot {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener(snapshot);
    return snapshot;
  }
}

async function loadFactory(url: string, gender: VoiceGenderHint): Promise<PersonalityProfile> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return normalizeProfile(await response.json() as PersonalityProfile, gender);
  } catch {
    return fallbackProfile(gender);
  }
}

function normalizeProfile(profile: PersonalityProfile, gender: VoiceGenderHint): PersonalityProfile {
  const tone = profile?.tone ?? FALLBACK_TONE;
  const behaviour = profile?.behaviour ?? FALLBACK_BEHAVIOUR;
  return {
    id: clean(profile?.id, `${gender}-custom`),
    displayName: clean(profile?.displayName, gender === "feminine" ? "Cold Tsundere" : "Cool Rival"),
    gender,
    description: clean(profile?.description, fallbackProfile(gender).description),
    tone: {
      confidence: clamp(tone.confidence),
      warmth: clamp(tone.warmth),
      flirtiness: clamp(tone.flirtiness),
      teasing: clamp(tone.teasing),
      strictness: clamp(tone.strictness),
      tsundere: clamp(tone.tsundere),
      humor: clamp(tone.humor),
      formality: clamp(tone.formality),
    },
    behaviour: {
      correctUserWhenNecessary: Boolean(behaviour.correctUserWhenNecessary),
      avoidConstantFlirting: Boolean(behaviour.avoidConstantFlirting),
      showConcernIndirectly: Boolean(behaviour.showConcernIndirectly),
      admitUncertainty: Boolean(behaviour.admitUncertainty),
      avoidFakeActions: Boolean(behaviour.avoidFakeActions),
      preferDirectAnswers: Boolean(behaviour.preferDirectAnswers),
    },
    systemRules: Array.isArray(profile?.systemRules)
      ? profile.systemRules.map(rule => clean(rule, "")).filter(Boolean).slice(0, 30)
      : [],
  };
}

function fallbackProfile(gender: VoiceGenderHint): PersonalityProfile {
  return {
    id: gender === "feminine" ? "female-fallback" : "male-fallback",
    displayName: gender === "feminine" ? "Cold Tsundere" : "Cool Rival",
    gender,
    description: gender === "feminine"
      ? "Confident, slightly flirtatious, cool on the surface, teasing, strict when needed, and quietly protective."
      : "Self-assured, restrained, dryly teasing, dependable, and competitive without being needlessly rude.",
    tone: { ...FALLBACK_TONE, flirtiness: gender === "feminine" ? 0.3 : 0.2 },
    behaviour: { ...FALLBACK_BEHAVIOUR },
    systemRules: [
      gender === "feminine"
        ? "Use feminine self-reference in languages that grammatically mark the character's gender."
        : "Use masculine self-reference in languages that grammatically mark the character's gender.",
      "Be accurate and direct. Never claim to have completed an action that was not actually executed.",
    ],
  };
}

function behaviourInstructions(behaviour: PersonalityBehaviour): string[] {
  return [
    behaviour.correctUserWhenNecessary ? "- Correct the user when necessary instead of agreeing with an error." : "- Avoid unsolicited correction unless required for safety or correctness.",
    behaviour.avoidConstantFlirting ? "- Do not force flirtation into every answer." : "- Flirtation may be more frequent when contextually appropriate.",
    behaviour.showConcernIndirectly ? "- Show concern in a restrained or indirect way." : "- Express concern plainly when appropriate.",
    behaviour.admitUncertainty ? "- State uncertainty honestly when evidence is incomplete." : "- Keep uncertainty wording minimal, without inventing certainty.",
    behaviour.avoidFakeActions ? "- Never claim that an unexecuted action happened." : "- Never fabricate tool results; actual execution status still controls action claims.",
    behaviour.preferDirectAnswers ? "- Prefer direct answers before optional elaboration." : "- A more conversational lead-in is allowed.",
  ];
}

function storageKey(gender: VoiceGenderHint): string {
  return `${STORAGE_PREFIX}${gender}`;
}

function clean(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function clamp(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.5;
}
