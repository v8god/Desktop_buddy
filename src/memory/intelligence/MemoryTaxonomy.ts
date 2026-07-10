import type { MemoryProposal } from "../../services/voice-manager/VoiceConversationTypes";
import {
  canonicalCollection,
  collectionGraphKey,
  displayCollectionLabel,
  personSubjectKey,
  structuredSlug,
  subjectGraphKey,
  type StructuredSubjectType,
} from "../structured/StructuredMemory";
import { normalizeMemoryText } from "../vectors/HashedTokenVectorizer";

export interface NormalizedAIClassification {
  readonly memoryType: NonNullable<MemoryProposal["memoryType"]>;
  readonly category: string;
  readonly content: string;
  readonly subjectType: StructuredSubjectType;
  readonly subjectKey: string;
  readonly subjectLabel: string;
  readonly predicate: string;
  readonly object: string;
  readonly collectionKey: string | null;
  readonly collectionLabel: string | null;
  readonly recordType: "structured-relation" | "collection-item" | "single-value" | "decision" | "correction" | "qa" | "temporary";
  readonly slotKey: string;
  readonly graphKeys: readonly string[];
  readonly aliases: readonly string[];
  readonly autoConfirm: boolean;
  readonly reviewReason: string | null;
}

const COLLECTION_ALIASES: Readonly<Record<string, readonly string[]>> = {
  anime: ["anime", "animes", "anime-to-watch", "anime watched", "anime watch list"],
  movie: ["movie", "movies", "film", "films", "movie-to-watch", "movie watch list"],
  series: ["series", "show", "shows", "tv show", "tv series", "web series", "series-to-watch"],
  game: ["game", "games", "video game", "video games", "games-to-play"],
  book: ["book", "books", "novel", "novels", "books-to-read"],
  song: ["song", "songs", "music", "track", "tracks", "playlist"],
  food: ["food", "foods", "dish", "dishes", "things-to-eat"],
  restaurant: ["restaurant", "restaurants", "cafe", "cafes", "places-to-eat"],
  place: ["place", "places", "destination", "destinations", "travel destination", "places-to-visit"],
  "project-idea": ["project idea", "project ideas", "idea", "ideas"],
  "gift-idea": ["gift idea", "gift ideas", "gifts"],
  "api-provider": ["api provider", "api providers", "ai provider", "ai providers"],
  friend: ["friend", "friends", "people"],
};

const SINGLE_VALUE_PREDICATES = new Set([
  "favorite", "preferred", "name", "role", "location", "current-project", "relationship",
]);

export function normalizeAIClassification(proposal: MemoryProposal): NormalizedAIClassification {
  const memoryType = proposal.memoryType ?? inferMemoryType(proposal);
  const category = structuredSlug(proposal.category || memoryType);
  const subjectType = proposal.subjectType ?? "user";
  const subjectLabel = clean(proposal.subjectLabel) || (subjectType === "user" ? "User" : titleCase(subjectType));
  const subjectKey = subjectType === "user"
    ? "user"
    : subjectType === "person"
      ? personSubjectKey(subjectLabel)
      : `${subjectType}:${structuredSlug(subjectLabel)}`;
  const object = clean(proposal.object) || inferObject(proposal.content);
  const collection = resolveCollection(proposal.collectionKey, proposal.collectionLabel, proposal.category);
  const predicate = structuredSlug(clean(proposal.predicate) || inferPredicate(memoryType, proposal.content, collection?.key));
  const recordType = resolveRecordType(memoryType, predicate, Boolean(collection));
  const aliases = unique((proposal.aliases ?? []).map(clean).filter(Boolean));
  const collectionKey = collection?.key ?? null;
  const collectionLabel = collection?.label ?? null;
  const objectSlug = structuredSlug(object || proposal.content);
  const slotKey = recordType === "single-value"
    ? `record:${subjectKey}:${predicate}`
    : recordType === "collection-item"
      ? `record:${subjectKey}:${predicate}:${collectionKey ?? "general"}:${objectSlug}`
      : `${recordType}:${subjectKey}:${predicate}:${objectSlug}`;

  const graphKeys = unique([
    `type:${recordType}`,
    `category:${category}`,
    subjectGraphKey(subjectKey),
    `predicate:${predicate}`,
    `object:${objectSlug}`,
    ...(collectionKey ? [collectionGraphKey(subjectKey, collectionKey), `topic:${collectionKey}`] : []),
    ...aliases.map(alias => `alias:${structuredSlug(alias)}`),
  ]);

  const classificationComplete = Boolean(object)
    && (recordType !== "collection-item" || Boolean(collectionKey));
  const explicitStructured = memoryType === "collection-item" || memoryType === "entity-relation"
    || memoryType === "decision" || memoryType === "correction";
  const autoConfirm = classificationComplete && (
    (memoryType === "collection-item" && proposal.confidence >= 0.90 && proposal.importance >= 5)
    || (explicitStructured && proposal.confidence >= 0.92 && proposal.importance >= 7)
    || (memoryType === "fact" && proposal.confidence >= 0.93 && proposal.importance >= 8)
  );

  const reviewReason = autoConfirm
    ? null
    : !classificationComplete
      ? "The AI did not provide enough structured classification information."
      : proposal.confidence < 0.90
        ? "The AI was not confident enough about this classification."
        : "This memory should be reviewed before it becomes a confirmed structured record.";

  return {
    memoryType,
    category,
    content: clean(proposal.content),
    subjectType,
    subjectKey,
    subjectLabel,
    predicate,
    object,
    collectionKey,
    collectionLabel,
    recordType,
    slotKey,
    graphKeys,
    aliases,
    autoConfirm,
    reviewReason,
  };
}

export function canonicalCollectionFromAI(value: string | undefined): { readonly key: string; readonly label: string } | null {
  if (!value) return null;
  const direct = canonicalCollection(value);
  if (direct) return direct;
  const normalized = normalizeMemoryText(value);
  for (const key of Object.keys(COLLECTION_ALIASES)) {
    const aliases = COLLECTION_ALIASES[key];
    if (key === normalized || aliases.some(alias => normalizeMemoryText(alias) === normalized)) {
      return { key, label: displayCollectionLabel(key) };
    }
  }
  return null;
}

function resolveCollection(...values: Array<string | undefined>): { readonly key: string; readonly label: string } | null {
  for (const value of values) {
    const resolved = canonicalCollectionFromAI(value);
    if (resolved) return resolved;
  }
  return null;
}

function inferMemoryType(proposal: MemoryProposal): NonNullable<MemoryProposal["memoryType"]> {
  const value = `${proposal.category} ${proposal.content}`.toLocaleLowerCase();
  if (/\b(?:list|watch|read|play|collection|anime|movie|series|game|book|song)\b/iu.test(value)) return "collection-item";
  if (/\b(?:decided|decision|approved|rejected|requirement)\b/iu.test(value)) return "decision";
  if (/\b(?:correction|actually|instead|supersedes|changed from)\b/iu.test(value)) return "correction";
  if (/\b(?:friend|person|relationship|likes|dislikes|wants)\b/iu.test(value)) return "entity-relation";
  if (/\b(?:today|tomorrow|yesterday|for now|might|maybe)\b/iu.test(value)) return "temporary";
  return "fact";
}

function inferPredicate(
  memoryType: NonNullable<MemoryProposal["memoryType"]>,
  content: string,
  collectionKey: string | undefined,
): string {
  const normalized = normalizeMemoryText(content);
  if (/\b(?:does not want to watch|doesnt want to watch|do not want to watch)\b/iu.test(normalized)) return "does-not-want-to-watch";
  if (/\b(?:want to watch|would like to watch|plan to watch)\b/iu.test(normalized)) return "wants-to-watch";
  if (/\b(?:watched|have seen|saw)\b/iu.test(normalized)) return "watched";
  if (/\b(?:dislike|hate|does not like|dont like)\b/iu.test(normalized)) return "dislikes";
  if (/\b(?:favorite|favourite)\b/iu.test(normalized)) return "favorite";
  if (/\b(?:like|love|enjoy|prefer)\b/iu.test(normalized)) return "likes";
  if (memoryType === "decision") return "decision";
  if (memoryType === "correction") return "corrects";
  if (memoryType === "qa") return "answers";
  if (collectionKey === "book") return "wants-to-read";
  if (collectionKey === "game") return "wants-to-play";
  return memoryType === "collection-item" ? "wants" : "states";
}

function inferObject(content: string): string {
  const cleaned = clean(content).replace(/[.?!]+$/u, "");
  const patterns = [
    /\b(?:want|would like|plan|intend)\s+to\s+(?:watch|read|play|visit|eat)\s+(.+)$/iu,
    /\b(?:like|love|enjoy|prefer|watched|read|played)\s+(.+)$/iu,
    /\b(?:is|are)\s+(.+)$/iu,
  ];
  for (const pattern of patterns) {
    const match = cleaned.match(pattern);
    if (match?.[1]) return clean(match[1]);
  }
  return cleaned;
}

function resolveRecordType(
  memoryType: NonNullable<MemoryProposal["memoryType"]>,
  predicate: string,
  hasCollection: boolean,
): NormalizedAIClassification["recordType"] {
  if (memoryType === "collection-item" || hasCollection) return "collection-item";
  if (memoryType === "decision") return "decision";
  if (memoryType === "correction") return "correction";
  if (memoryType === "qa") return "qa";
  if (memoryType === "temporary") return "temporary";
  if (SINGLE_VALUE_PREDICATES.has(predicate) || predicate.startsWith("favorite-")) return "single-value";
  return "structured-relation";
}

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 800) : "";
}

function titleCase(value: string): string {
  return value.replace(/[-_]/g, " ").replace(/\b\w/g, letter => letter.toUpperCase());
}

function unique(values: readonly string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}
