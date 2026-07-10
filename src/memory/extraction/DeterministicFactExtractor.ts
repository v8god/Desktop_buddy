import type { ExtractedFact, FactDecision, MemoryDurability } from "../models/MemoryTypes";
import {
  canonicalCollection,
  collectionGraphKey,
  personSubjectKey,
  splitStructuredValues,
  structuredSlug,
  subjectGraphKey,
  type KnownPersonReference,
  type StructuredSubjectType,
} from "../structured/StructuredMemory";
import { normalizeMemoryText } from "../vectors/HashedTokenVectorizer";

export interface MemoryExtractionContext {
  readonly activePerson?: KnownPersonReference | null;
}

export interface MemoryFactExtractor {
  readonly id: string;
  extract(text: string, context?: MemoryExtractionContext): readonly ExtractedFact[];
}

interface FactDraft {
  readonly slot: string;
  readonly content: string;
  readonly factType: string;
  readonly importance: number;
  readonly confidence: number;
  readonly durability: MemoryDurability;
  readonly tags?: readonly string[];
  readonly entities?: readonly string[];
  readonly graphKeys?: readonly string[];
  readonly extraMetadata?: Record<string, unknown>;
  readonly forceStore?: boolean;
  readonly reviewReason?: string;
}

interface StructuredDraftInput {
  readonly subjectKey: string;
  readonly subjectLabel: string;
  readonly subjectType: StructuredSubjectType;
  readonly predicate: string;
  readonly object: string;
  readonly collectionKey?: string;
  readonly collectionLabel?: string;
  readonly confidence: number;
  readonly importance?: number;
  readonly forceStore?: boolean;
  readonly namedSubject?: boolean;
  readonly reviewReason?: string;
}

const SECRET_ASSIGNMENT_PATTERN = /\b(password|passcode|pin|otp|one[- ]time password|verification code|security code|temporary code|api[- ]?key|access[- ]?token|refresh[- ]?token|secret|recovery phrase|seed phrase)\b\s*(?:is|was|=|:)\s*["']?[\p{L}\p{N}_+\/=\-]{4,}/iu;
const PRIVATE_KEY_BLOCK_PATTERN = /-----BEGIN(?: [A-Z]+)? PRIVATE KEY-----/u;
const QUESTION_START = /^(who|what|when|where|why|how|can|could|would|should|do|does|did|is|are|am|will|may)\b/iu;
const TEMPORARY_HINT = /\b(for now|right now|today|tonight|this morning|this afternoon|this evening|this week|temporar(?:y|ily)|at the moment|currently feeling)\b/iu;
const PRECISE_ADDRESS_HINT = /\b(flat|apartment|house|street|road|lane|sector|block|postal|postcode|zip)\b.{0,40}\b\d{2,}\b/iu;
const RELATION_WORDS = "friend|brother|sister|mother|father|partner|wife|husband|manager|teacher|mentor|cousin|colleague";
const PERSON_PREFERENCE_VERBS = "does not want to watch|doesn't want to watch|does not like|doesn't like|cannot stand|wants to watch|does not want|doesn't want|likes|loves|enjoys|dislikes|hates|wants";

export function containsSensitiveMemory(text: string): boolean {
  return SECRET_ASSIGNMENT_PATTERN.test(text)
    || PRIVATE_KEY_BLOCK_PATTERN.test(text)
    || PRECISE_ADDRESS_HINT.test(text);
}

export class DeterministicFactExtractor implements MemoryFactExtractor {
  readonly id = "deterministic-memory-policy-v3-structured-stacks";

  extract(text: string, context: MemoryExtractionContext = {}): readonly ExtractedFact[] {
    const normalized = cleanSentence(text);
    if (normalized.length < 3) return [];
    if (containsSensitiveMemory(normalized)) return [];

    const drafts: FactDraft[] = [];
    const add = (draft: FactDraft) => {
      const content = cleanCapturedFact(draft.content);
      if (content.length < 3 || content.length > 360) return;
      drafts.push({ ...draft, content });
    };

    let handledPreference = false;

    // Structured commands are checked before generic “remember that…” so the
    // memory keeps queryable subject/predicate/object fields instead of one blob.
    const explicitCollection = normalized.match(/^\s*(?:please\s+)?(?:remember|add)\s+(.+?)\s+(?:as|to)\s+(?:my\s+)?([\p{L}\s-]{2,40}?)(?:\s+list)?\s*$/iu);
    if (explicitCollection) {
      const collection = canonicalCollection(explicitCollection[2]);
      if (collection) {
        for (const value of splitStructuredValues(explicitCollection[1])) {
          add(this.structuredDraft({
            subjectKey: "user",
            subjectLabel: "User",
            subjectType: "user",
            predicate: "likes",
            object: value,
            collectionKey: collection.key,
            collectionLabel: collection.label,
            confidence: 1,
            importance: 9,
            forceStore: true,
          }));
        }
        handledPreference = true;
      }
    }

    const addToList = normalized.match(/^\s*add\s+(.+?)\s+to\s+my\s+([\p{L}\s-]{2,40}?)(?:\s+list)?\s*$/iu);
    if (addToList) {
      const collection = canonicalCollection(addToList[2]);
      if (collection) {
        for (const value of splitStructuredValues(addToList[1])) {
          add(this.structuredDraft({
            subjectKey: "user",
            subjectLabel: "User",
            subjectType: "user",
            predicate: "likes",
            object: value,
            collectionKey: collection.key,
            collectionLabel: collection.label,
            confidence: 1,
            importance: 9,
            forceStore: true,
          }));
        }
        handledPreference = true;
      }
    }

    const listIncludes = normalized.match(/\bmy\s+([\p{L}\s-]{2,40}?)\s+list\s+(?:includes|contains|has)\s+(.+)/iu);
    if (listIncludes) {
      const collection = canonicalCollection(listIncludes[1]);
      if (collection) {
        for (const value of splitStructuredValues(listIncludes[2])) {
          add(this.structuredDraft({
            subjectKey: "user",
            subjectLabel: "User",
            subjectType: "user",
            predicate: "likes",
            object: value,
            collectionKey: collection.key,
            collectionLabel: collection.label,
            confidence: 0.94,
            importance: 8,
          }));
        }
        handledPreference = true;
      }
    }

    const userCategoryPreference = normalized.match(/\b(?:i like|i love|i enjoy|i watch|i watched|i am watching|i'm watching|i want to watch)\s+(?:an?\s+|the\s+)?(anime|animes|movie|movies|film|films|series|show|shows|game|games|book|books|novel|novels|song|songs)\s+(.+)/iu);
    if (userCategoryPreference) {
      const collection = canonicalCollection(userCategoryPreference[1]);
      if (collection) {
        const verb = userCategoryPreference[0].toLocaleLowerCase();
        const predicate = verb.includes("want to watch") ? "wants-to-watch" : verb.includes("watched") ? "watched" : "likes";
        for (const value of splitStructuredValues(userCategoryPreference[2])) {
          add(this.structuredDraft({
            subjectKey: "user",
            subjectLabel: "User",
            subjectType: "user",
            predicate,
            object: value,
            collectionKey: collection.key,
            collectionLabel: collection.label,
            confidence: TEMPORARY_HINT.test(normalized) ? 0.72 : 0.91,
            importance: 8,
            reviewReason: TEMPORARY_HINT.test(normalized) ? "This collection statement sounds temporary." : undefined,
          }));
        }
        handledPreference = true;
      }
    }

    const namedPersonFavorite = normalized.match(new RegExp(`\\bmy\\s+(${RELATION_WORDS})\\s+([\\p{L}][\\p{L}.'-]*(?:\\s+[\\p{L}][\\p{L}.'-]*){0,3})'?s\\s+favou?rite\\s+([\\p{L}\\p{N}\\s_-]{2,45})\\s+is\\s+(.+)`, "iu"));
    if (namedPersonFavorite) {
      const relation = namedPersonFavorite[1].toLocaleLowerCase();
      const person = cleanCapturedFact(namedPersonFavorite[2]);
      const property = cleanCapturedFact(namedPersonFavorite[3]);
      const value = cleanCapturedFact(namedPersonFavorite[4]);
      add(this.structuredDraft({
        subjectKey: personSubjectKey(person),
        subjectLabel: person,
        subjectType: "person",
        predicate: `favorite-${structuredSlug(property)}`,
        object: value,
        confidence: 0.96,
        importance: 8,
        namedSubject: true,
        reviewReason: `This stores a ${relation}'s preference.`,
      }, "single-value"));
      handledPreference = true;
    }

    const namedPersonPreference = normalized.match(new RegExp(`\\bmy\\s+(${RELATION_WORDS})\\s+([\\p{L}][\\p{L}.'-]*(?:\\s+[\\p{L}][\\p{L}.'-]*){0,3})\\s+(${PERSON_PREFERENCE_VERBS})\\s+(.+)`, "iu"));
    if (namedPersonPreference) {
      const relation = namedPersonPreference[1].toLocaleLowerCase();
      const person = cleanCapturedFact(namedPersonPreference[2]);
      const verb = namedPersonPreference[3];
      const object = cleanCapturedFact(namedPersonPreference[4]);
      add(this.structuredDraft({
        subjectKey: personSubjectKey(person),
        subjectLabel: person,
        subjectType: "person",
        predicate: mapPreferencePredicate(verb),
        object,
        confidence: 0.94,
        importance: 8,
        namedSubject: true,
        reviewReason: `This stores information about the user's ${relation}.`,
      }));
      handledPreference = true;
    }

    const activePersonPreference = normalized.match(new RegExp(`^(?:he|she|they)\\s+(${PERSON_PREFERENCE_VERBS})\\s+(.+)`, "iu"));
    if (activePersonPreference && context.activePerson) {
      add(this.structuredDraft({
        subjectKey: context.activePerson.key,
        subjectLabel: context.activePerson.label,
        subjectType: "person",
        predicate: mapPreferencePredicate(activePersonPreference[1]),
        object: cleanCapturedFact(activePersonPreference[2]),
        confidence: 0.79,
        importance: 7,
        namedSubject: false,
        reviewReason: `The pronoun was linked to ${context.activePerson.label}; review it in case the speaker changed subjects.`,
      }));
      handledPreference = true;
    }

    const barePersonPreference = !handledPreference
      ? normalized.match(new RegExp(`^([\\p{L}][\\p{L}.'-]*(?:\\s+[\\p{L}][\\p{L}.'-]*){0,3})\\s+(${PERSON_PREFERENCE_VERBS})\\s+(.+)`, "iu"))
      : null;
    if (barePersonPreference && !/^i$/iu.test(barePersonPreference[1])) {
      const person = cleanCapturedFact(barePersonPreference[1]);
      const contextMatch = context.activePerson?.label.toLocaleLowerCase() === person.toLocaleLowerCase();
      add(this.structuredDraft({
        subjectKey: contextMatch && context.activePerson ? context.activePerson.key : personSubjectKey(person),
        subjectLabel: contextMatch && context.activePerson ? context.activePerson.label : person,
        subjectType: "person",
        predicate: mapPreferencePredicate(barePersonPreference[2]),
        object: cleanCapturedFact(barePersonPreference[3]),
        confidence: contextMatch ? 0.88 : 0.76,
        importance: 7,
        namedSubject: true,
        reviewReason: contextMatch ? undefined : "A named person was detected without an explicit relationship; review once before it is used.",
      }));
      handledPreference = true;
    }

    const explicit = normalized.match(/\b(?:please\s+)?remember(?: that)?\s+(.+)/iu);
    if (explicit && drafts.length === 0) {
      const remembered = cleanCapturedFact(explicit[1]);
      if (remembered) {
        return [this.finalize({
          slot: `explicit:${stableSemanticKey(remembered)}`,
          content: remembered,
          factType: "explicit",
          importance: 10,
          confidence: 1,
          durability: "permanent",
          tags: ["explicit-memory"],
          entities: topTerms(remembered, 4),
          forceStore: true,
        })];
      }
    }

    if (normalized.endsWith("?") || QUESTION_START.test(normalized)) {
      return deduplicate(drafts.map(draft => this.finalize(draft)));
    }

    const name = normalized.match(/\b(?:my name is|call me|you can call me)\s+([\p{L}][\p{L}\s.'-]{0,50})/iu);
    if (name) add({
      slot: "identity:name",
      content: `The user's preferred name is ${name[1].trim()}.`,
      factType: "identity",
      importance: 10,
      confidence: 0.99,
      durability: "permanent",
      tags: ["identity", "name"],
      entities: [name[1].trim()],
    });

    const role = normalized.match(/\b(?:i work as|my role is|my job is)\s+(?:an?\s+)?([^,.!?]{2,80})\s+(?:at|for)\s+([^,.!?]{2,80})/iu)
      ?? normalized.match(/\b(?:i am|i'm)\s+(?:an?\s+)([^,.!?]{2,80})\s+(?:at|for)\s+([^,.!?]{2,80})/iu)
      ?? normalized.match(/\b(?:i work as|my role is|my job is)\s+(?:an?\s+)?([^,.!?]{2,100})/iu);
    if (role) {
      const roleValue = role[1].trim();
      const organisation = role[2]?.trim();
      add({
        slot: `identity:role:${stableSemanticKey(organisation ?? roleValue, 5)}`,
        content: organisation
          ? `The user works as ${roleValue} at ${organisation}.`
          : `The user's role is ${roleValue}.`,
        factType: "identity",
        importance: 9,
        confidence: 0.92,
        durability: "long-term",
        tags: ["identity", "work"],
        entities: [roleValue, ...(organisation ? [organisation] : [])],
      });
    }

    const favourite = normalized.match(/\bmy favou?rite\s+([\p{L}\p{N}\s_-]{2,45})\s+is\s+(.+)/iu);
    if (favourite) {
      const category = cleanCapturedFact(favourite[1]);
      const value = cleanCapturedFact(favourite[2]);
      add({
        slot: `favorite:${stableSemanticKey(category)}`,
        content: `The user's favorite ${category} is ${value}.`,
        factType: "preference",
        importance: 9,
        confidence: 0.97,
        durability: "long-term",
        tags: ["preference", "favorite", category],
        entities: [value],
        graphKeys: ["subject:user", `predicate:favorite-${structuredSlug(category)}`, `object:${structuredSlug(value)}`],
        extraMetadata: {
          recordType: "single-value",
          subjectKey: "user",
          subjectLabel: "User",
          subjectType: "user",
          predicate: `favorite-${structuredSlug(category)}`,
          object: value,
        },
      });
    }

    if (!handledPreference) {
      const dislike = normalized.match(/\b(?:i dislike|i hate|i do not like|i don't like|i cannot stand)\s+(.+)/iu);
      if (dislike) {
        const value = cleanCapturedFact(dislike[1]);
        add(this.structuredDraft({
          subjectKey: "user",
          subjectLabel: "User",
          subjectType: "user",
          predicate: "dislikes",
          object: value,
          confidence: 0.9,
          importance: 7,
        }));
      }

      const like = normalized.match(/\b(?:i like|i love|i enjoy|i prefer)\s+(.+)/iu);
      if (like && !/^to\s+(?:know|ask|see|understand|find|check|tell)\b/iu.test(like[1])) {
        const value = cleanCapturedFact(like[1]);
        add(this.structuredDraft({
          subjectKey: "user",
          subjectLabel: "User",
          subjectType: "user",
          predicate: "likes",
          object: value,
          confidence: TEMPORARY_HINT.test(value) ? 0.66 : 0.88,
          importance: 7,
          reviewReason: TEMPORARY_HINT.test(value) ? "The preference sounds temporary." : undefined,
        }));
      }
    }

    const project = normalized.match(/\b(?:i am|i'm|we are|we're)\s+(?:working on|building|creating|developing|designing)\s+(.+)/iu);
    if (project) {
      const value = cleanCapturedFact(project[1]);
      add({
        slot: `project:${stableSemanticKey(value, 8)}`,
        content: `The user is working on ${value}.`,
        factType: "project",
        importance: 8,
        confidence: 0.9,
        durability: "long-term",
        tags: ["project", "current-work"],
        entities: [shortEntity(value)],
      });
    }

    const goal = normalized.match(/\b(?:my goal is|my aim is|i plan to|i intend to|i want to)\s+(.+)/iu);
    if (goal && !/^ask|^know|^see|^check|^find|^tell/iu.test(goal[1].trim())) {
      const value = cleanCapturedFact(goal[1]);
      add({
        slot: `goal:${stableSemanticKey(value, 8)}`,
        content: `The user's goal is to ${value}.`,
        factType: "goal",
        importance: 8,
        confidence: /\b(my goal|my aim|i plan|i intend)\b/iu.test(normalized) ? 0.86 : 0.72,
        durability: "long-term",
        tags: ["goal"],
        entities: topTerms(value, 4),
        reviewReason: /\bi want to\b/iu.test(normalized) ? "A one-off request can look like a long-term goal." : undefined,
      });
    }

    const routine = normalized.match(/\b(?:i usually|i normally|i always|every day i|every week i|on weekdays i)\s+(.+)/iu);
    if (routine) {
      const value = cleanCapturedFact(routine[1]);
      add({
        slot: `routine:${stableSemanticKey(value, 8)}`,
        content: `The user routinely ${value}.`,
        factType: "routine",
        importance: 7,
        confidence: 0.84,
        durability: "long-term",
        tags: ["routine"],
        entities: topTerms(value, 3),
      });
    }

    const location = normalized.match(/\b(?:i live in|i am based in|i'm based in)\s+([^,.!?]{2,100})/iu);
    if (location) {
      const value = cleanCapturedFact(location[1]);
      add({
        slot: "identity:location",
        content: `The user is based in ${value}.`,
        factType: "identity",
        importance: 8,
        confidence: 0.9,
        durability: "long-term",
        tags: ["identity", "location"],
        entities: [value],
      });
    }

    const relationship = normalized.match(new RegExp(`\\bmy\\s+(${RELATION_WORDS})'?s?\\s+name is\\s+([\\p{L}][\\p{L}\\s.'-]{0,60})`, "iu"));
    if (relationship) {
      const relation = relationship[1].toLocaleLowerCase();
      const person = relationship[2].trim();
      add({
        slot: `relationship:${relation}:${structuredSlug(person)}`,
        content: `The user's ${relation} is named ${person}.`,
        factType: "relationship",
        importance: 7,
        confidence: 0.86,
        durability: "long-term",
        tags: ["relationship", relation],
        entities: [person],
        graphKeys: [subjectGraphKey(personSubjectKey(person)), `relation:${relation}`, `entity:${structuredSlug(person)}`],
        extraMetadata: {
          recordType: "single-value",
          subjectKey: personSubjectKey(person),
          subjectLabel: person,
          subjectType: "person",
          predicate: "relationship",
          object: relation,
          namedSubject: true,
        },
        reviewReason: "This stores information about another person, so it should be reviewed once.",
      });
    }

    const standingInstruction = normalized.match(/\b(?:from now on|always|whenever possible)\s+(.+)/iu);
    if (standingInstruction) {
      const value = cleanCapturedFact(standingInstruction[1]);
      add({
        slot: `instruction:${stableSemanticKey(value, 8)}`,
        content: `Standing instruction from the user: ${value}.`,
        factType: "instruction",
        importance: 9,
        confidence: 0.9,
        durability: "permanent",
        tags: ["instruction", "constraint"],
        entities: topTerms(value, 4),
      });
    }

    return deduplicate(drafts.map(draft => this.finalize(draft)));
  }

  private structuredDraft(input: StructuredDraftInput, recordType: "structured-relation" | "collection-item" | "single-value" = input.collectionKey ? "collection-item" : "structured-relation"): FactDraft {
    const object = cleanCapturedFact(input.object);
    const predicate = structuredSlug(input.predicate);
    const subjectKey = input.subjectKey;
    const collectionKey = input.collectionKey ? structuredSlug(input.collectionKey) : undefined;
    const slot = recordType === "single-value"
      ? `record:${subjectKey}:${predicate}`
      : `record:${subjectKey}:${predicate}:${collectionKey ?? "general"}:${structuredSlug(object)}`;
    const graphKeys = [
      "type:structured-memory",
      subjectGraphKey(subjectKey),
      `predicate:${predicate}`,
      `object:${structuredSlug(object)}`,
      ...(collectionKey ? [collectionGraphKey(subjectKey, collectionKey), `topic:${collectionKey}`] : []),
    ];
    const subject = input.subjectType === "user" ? "The user" : input.subjectLabel;
    const content = structuredSentence(subject, input.predicate, object, input.collectionLabel);
    return {
      slot,
      content,
      factType: recordType === "collection-item" ? "collection-item" : "structured-relation",
      importance: input.importance ?? 7,
      confidence: input.confidence,
      durability: "long-term",
      tags: ["structured-memory", input.predicate, ...(collectionKey ? [collectionKey] : [])],
      entities: [input.subjectLabel, object],
      graphKeys,
      forceStore: input.forceStore,
      reviewReason: input.reviewReason,
      extraMetadata: {
        recordType,
        subjectKey,
        subjectLabel: input.subjectLabel,
        subjectType: input.subjectType,
        predicate: input.predicate,
        object,
        collectionKey,
        collectionLabel: input.collectionLabel,
        sequenceMode: recordType === "collection-item" ? "created-at" : undefined,
        namedSubject: input.namedSubject ?? input.subjectType !== "person",
      },
    };
  }

  private finalize(draft: FactDraft): ExtractedFact {
    const temporary = TEMPORARY_HINT.test(draft.content);
    const confidence = Math.max(0, Math.min(1, draft.confidence - (temporary && draft.durability !== "session" ? 0.12 : 0)));
    const decision: FactDecision = draft.forceStore || confidence >= 0.84 ? "store" : "review";
    const tags = unique((draft.tags ?? []).map(normalizeLabel).filter(Boolean));
    const entities = unique((draft.entities ?? []).map(cleanCapturedFact).filter(value => value.length >= 2).slice(0, 8));
    const graphKeys = unique([
      `type:${normalizeLabel(draft.factType)}`,
      ...tags.map(tag => `tag:${tag}`),
      ...entities.map(entity => `entity:${normalizeLabel(entity)}`),
      ...(draft.graphKeys ?? []).map(key => key.trim()).filter(Boolean),
    ]);

    return {
      key: draft.slot,
      content: cleanCapturedFact(draft.content),
      importance: draft.importance,
      confidence,
      durability: draft.durability,
      decision,
      metadata: {
        factType: draft.factType,
        slotKey: draft.slot,
        confidence,
        durability: draft.durability,
        extractionPolicy: this.id,
        graphKeys,
        tags,
        entities,
        ...draft.extraMetadata,
        reviewReason: decision === "review" ? (draft.reviewReason ?? "The wording is useful but not certain enough for automatic long-term memory.") : undefined,
      },
    };
  }
}

export function metadataForManualFact(content: string): Record<string, unknown> {
  const entities = topTerms(content, 5);
  return {
    factType: "manual",
    slotKey: `manual:${stableSemanticKey(content)}`,
    confidence: 1,
    durability: "permanent",
    extractionPolicy: "manual-user-confirmed",
    tags: ["manual"],
    entities,
    graphKeys: ["type:manual", "tag:manual", ...entities.map(entity => `entity:${normalizeLabel(entity)}`)],
  };
}

function structuredSentence(subject: string, predicate: string, object: string, collectionLabel?: string): string {
  const collection = collectionLabel ? ` in the ${collectionLabel} stack` : "";
  if (predicate.startsWith("favorite-")) {
    return `${subject}'s ${predicate.replace(/^favorite-/, "favorite ").replace(/-/g, " ")} is ${object}.`;
  }
  const canonicalPredicate = ["likes", "dislikes", "wants-to-watch", "does-not-want-to-watch", "wants", "does-not-want", "watched"].includes(predicate)
    ? predicate
    : mapPreferencePredicate(predicate);
  switch (canonicalPredicate) {
    case "likes": return `${subject} likes ${object}${collection}.`;
    case "dislikes": return `${subject} dislikes ${object}${collection}.`;
    case "wants-to-watch": return `${subject} wants to watch ${object}${collection}.`;
    case "does-not-want-to-watch": return `${subject} does not want to watch ${object}${collection}.`;
    case "does-not-want": return `${subject} does not want ${object}${collection}.`;
    case "wants": return `${subject} wants ${object}${collection}.`;
    case "watched": return `${subject} watched ${object}${collection}.`;
    default:
      return `${subject} ${predicate.replace(/-/g, " ")} ${object}${collection}.`;
  }
}

function mapPreferencePredicate(value: string): string {
  const normalized = value.toLocaleLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ").trim();
  if (normalized.includes("does not want to watch") || normalized.includes("doesnt want to watch")) return "does-not-want-to-watch";
  if (normalized.includes("wants to watch")) return "wants-to-watch";
  if (normalized.includes("does not like") || normalized.includes("doesnt like") || normalized.includes("cannot stand") || normalized === "dislikes" || normalized === "hates") return "dislikes";
  if (normalized.includes("does not want") || normalized.includes("doesnt want")) return "does-not-want";
  if (normalized === "wants") return "wants";
  if (normalized === "watched") return "watched";
  return "likes";
}

function deduplicate(facts: readonly ExtractedFact[]): readonly ExtractedFact[] {
  const byKey = new Map<string, ExtractedFact>();
  for (const fact of facts) {
    const current = byKey.get(fact.key);
    if (!current || fact.confidence > current.confidence) byKey.set(fact.key, fact);
  }
  return [...byKey.values()];
}

function cleanSentence(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function cleanCapturedFact(value: string): string {
  return value.trim().replace(/[.?!]+$/, "").replace(/\s+/g, " ");
}

function stableSemanticKey(value: string, limit = 12): string {
  return normalizeMemoryText(value).split(" ").filter(Boolean).slice(0, limit).join("-") || "memory";
}

function normalizeLabel(value: string): string {
  return normalizeMemoryText(value).split(" ").slice(0, 8).join("-");
}

function shortEntity(value: string): string {
  return cleanCapturedFact(value).split(/[,.|]/)[0].trim().slice(0, 80);
}

function topTerms(text: string, limit: number): string[] {
  const counts = new Map<string, number>();
  for (const term of normalizeMemoryText(text).split(" ")) {
    if (term.length < 3) continue;
    counts.set(term, (counts.get(term) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, limit)
    .map(([term]) => term);
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
