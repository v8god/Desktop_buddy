/**
 * Epsilon.8 integration boundary. This deliberately does not read every memory
 * automatically. A later patch will connect the existing Phase 8 MemoryService
 * with explicit relevance, confidence and privacy checks.
 */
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
