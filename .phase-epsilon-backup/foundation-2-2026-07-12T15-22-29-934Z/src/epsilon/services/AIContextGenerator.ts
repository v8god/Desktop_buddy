import type {
  CompanionContextEvent,
  CompanionPreferences,
  CompanionReaction,
  DesktopAwarenessSnapshot,
} from "../models/CompanionTypes";

/**
 * Epsilon Foundation boundary for Epsilon.5.
 * The local engine never calls an AI provider by itself. A later Epsilon patch
 * can inject a provider-backed implementation after privacy, token budget and
 * relationship-memory context have been approved.
 */
export interface AIContextGenerator {
  generate(
    event: CompanionContextEvent,
    awareness: DesktopAwarenessSnapshot,
    preferences: CompanionPreferences,
  ): Promise<CompanionReaction | null>;
}

export class DisabledAIContextGenerator implements AIContextGenerator {
  async generate(): Promise<null> {
    return null;
  }
}
