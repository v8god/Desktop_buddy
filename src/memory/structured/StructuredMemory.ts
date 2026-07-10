import type { MemoryEntry } from "../models/MemoryTypes";
import { normalizeMemoryText } from "../vectors/HashedTokenVectorizer";

export type StructuredSubjectType = "user" | "person" | "project" | "topic";

export interface StructuredMemoryRecord {
  readonly recordType: "structured-relation" | "collection-item" | "single-value" | "decision" | "correction";
  readonly subjectKey: string;
  readonly subjectLabel: string;
  readonly subjectType: StructuredSubjectType;
  readonly predicate: string;
  readonly object: string;
  readonly collectionKey?: string;
  readonly collectionLabel?: string;
  readonly sequenceMode?: "created-at";
  readonly namedSubject?: boolean;
}

export interface KnownPersonReference {
  readonly key: string;
  readonly label: string;
}

const COLLECTION_ALIASES: Readonly<Record<string, readonly string[]>> = {
  anime: ["anime", "animes"],
  movie: ["movie", "movies", "film", "films"],
  series: ["series", "show", "shows", "tv series", "web series"],
  game: ["game", "games", "video game", "video games"],
  book: ["book", "books", "novel", "novels"],
  song: ["song", "songs", "music", "track", "tracks"],
  food: ["food", "foods", "dish", "dishes"],
  restaurant: ["restaurant", "restaurants", "cafe", "cafes"],
  place: ["place", "places", "destination", "destinations", "travel destination", "travel destinations"],
  "project-idea": ["project idea", "project ideas", "idea", "ideas"],
  "gift-idea": ["gift idea", "gift ideas", "gifts"],
  "api-provider": ["api provider", "api providers", "ai provider", "ai providers"],
  friend: ["friend", "friends", "people"],
};

export function structuredSlug(value: string): string {
  return normalizeMemoryText(value).split(" ").filter(Boolean).slice(0, 12).join("-") || "memory";
}

export function personSubjectKey(label: string): string {
  return `person:${structuredSlug(label)}`;
}

export function userCollectionGraphKey(collectionKey: string): string {
  return `collection:user:${structuredSlug(collectionKey)}`;
}

export function subjectGraphKey(subjectKey: string): string {
  return `subject:${subjectKey}`;
}

export function collectionGraphKey(subjectKey: string, collectionKey: string): string {
  return `collection:${subjectKey}:${structuredSlug(collectionKey)}`;
}

export function canonicalCollection(raw: string): { key: string; label: string } | null {
  const normalized = normalizeMemoryText(raw);
  for (const [key, aliases] of Object.entries(COLLECTION_ALIASES)) {
    if (aliases.some(alias => normalized === normalizeMemoryText(alias))) {
      return { key, label: displayCollectionLabel(key) };
    }
  }
  return null;
}

export function detectCollectionMention(text: string): { key: string; label: string } | null {
  const normalized = normalizeMemoryText(text);
  for (const [key, aliases] of Object.entries(COLLECTION_ALIASES)) {
    if (aliases.some(alias => {
      const needle = normalizeMemoryText(alias);
      return normalized === needle || normalized.includes(` ${needle} `) || normalized.startsWith(`${needle} `) || normalized.endsWith(` ${needle}`);
    })) {
      return { key, label: displayCollectionLabel(key) };
    }
  }
  return null;
}

export function displayCollectionLabel(key: string): string {
  const labels: Record<string, string> = {
    anime: "Anime",
    movie: "Movies",
    series: "Series",
    game: "Games",
    book: "Books",
    song: "Songs",
    food: "Food",
    restaurant: "Restaurants",
    place: "Places",
    "project-idea": "Project Ideas",
    "gift-idea": "Gift Ideas",
    "api-provider": "API Providers",
    friend: "Friends",
  };
  return labels[key] ?? key.replace(/[-_]/g, " ").replace(/\b\w/g, letter => letter.toUpperCase());
}

export function readStructuredRecord(entry: MemoryEntry): StructuredMemoryRecord | null {
  try {
    const parsed = JSON.parse(entry.metadataJson) as Record<string, unknown>;
    const recordType = parsed.recordType;
    const subjectKey = parsed.subjectKey;
    const subjectLabel = parsed.subjectLabel;
    const subjectType = parsed.subjectType;
    const predicate = parsed.predicate;
    const object = parsed.object;
    if (
      (recordType !== "structured-relation" && recordType !== "collection-item" && recordType !== "single-value" && recordType !== "decision" && recordType !== "correction")
      || typeof subjectKey !== "string"
      || typeof subjectLabel !== "string"
      || (subjectType !== "user" && subjectType !== "person" && subjectType !== "project" && subjectType !== "topic")
      || typeof predicate !== "string"
      || typeof object !== "string"
    ) {
      return null;
    }
    return {
      recordType,
      subjectKey,
      subjectLabel,
      subjectType,
      predicate,
      object,
      collectionKey: typeof parsed.collectionKey === "string" ? parsed.collectionKey : undefined,
      collectionLabel: typeof parsed.collectionLabel === "string" ? parsed.collectionLabel : undefined,
      sequenceMode: parsed.sequenceMode === "created-at" ? "created-at" : undefined,
      namedSubject: parsed.namedSubject === true,
    };
  } catch {
    return null;
  }
}

export function splitStructuredValues(raw: string): string[] {
  const cleaned = raw
    .trim()
    .replace(/[.?!]+$/, "")
    .replace(/\s+/g, " ")
    .replace(/^an?\s+/iu, "");
  if (!cleaned) return [];

  const pieces = cleaned
    .split(/\s*(?:,|;|\band\b)\s*/iu)
    .map(value => value.trim())
    .filter(value => value.length >= 2 && value.length <= 140);
  return pieces.length > 0 ? pieces : [cleaned];
}

export function predicateLabel(predicate: string): string {
  const labels: Record<string, string> = {
    likes: "likes",
    dislikes: "dislikes",
    "wants-to-watch": "wants to watch",
    "does-not-want-to-watch": "does not want to watch",
    wants: "wants",
    "does-not-want": "does not want",
    favorite: "favorite",
    watched: "watched",
    "watch-list": "watch list",
    decision: "decided",
    corrects: "corrects",
    "wants-to-read": "wants to read",
    "wants-to-play": "wants to play",
  };
  return labels[predicate] ?? predicate.replace(/-/g, " ");
}

export function formatStructuredRecord(record: StructuredMemoryRecord): string {
  const subject = record.subjectType === "user" ? "You" : record.subjectLabel;
  return `${subject} ${predicateLabel(record.predicate)} ${record.object}`;
}
