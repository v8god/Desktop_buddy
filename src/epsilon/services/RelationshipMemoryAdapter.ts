import type { MemoryService } from "../../memory/services/MemoryService";

export interface RelationshipMemoryFact {
  readonly id: string;
  readonly content: string;
  readonly confidence: number;
  readonly updatedAtMs: number;
}

export interface RelationshipMemoryAdapter {
  findRelevantFacts(query: string, limit: number): Promise<readonly RelationshipMemoryFact[]>;
}

export class EmptyRelationshipMemoryAdapter implements RelationshipMemoryAdapter {
  async findRelevantFacts(): Promise<readonly RelationshipMemoryFact[]> {
    return [];
  }
}

export class MemoryServiceRelationshipAdapter implements RelationshipMemoryAdapter {
  constructor(private readonly memory: MemoryService) {}

  async findRelevantFacts(query: string, limit: number): Promise<readonly RelationshipMemoryFact[]> {
    if (!query.trim() || !this.memory.getSnapshot().initialized) return [];
    const relevant = await this.memory.retrieveRelevant(query, Math.max(limit * 3, 8));
    return relevant
      .filter(item => item.entry.kind === "fact")
      .filter(item => item.score >= 0.62)
      .filter(item => isSafeRelationshipFact(item.entry.content))
      .slice(0, Math.max(0, limit))
      .map(item => ({
        id: item.entry.id,
        content: item.entry.content.trim().slice(0, 240),
        confidence: item.score,
        updatedAtMs: item.entry.updatedAt,
      }));
  }
}

function isSafeRelationshipFact(content: string): boolean {
  const normalized = content.trim();
  if (normalized.length < 4 || normalized.length > 500) return false;
  return !/\b(?:password|passcode|api[_ -]?key|access[_ -]?token|secret|credit card|cvv|otp)\b/iu.test(normalized);
}
