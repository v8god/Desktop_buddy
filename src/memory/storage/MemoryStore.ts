import { invoke } from "@tauri-apps/api/core";
import type {
  MemoryEntry,
  MemoryEntryInput,
  MemoryEntryKind,
  MemoryListQuery,
  MemoryStats,
} from "../models/MemoryTypes";

const EMPTY_STATS: MemoryStats = {
  total: 0,
  turns: 0,
  facts: 0,
  summaries: 0,
  candidates: 0,
  pinned: 0,
  databasePath: "Browser preview memory",
  vaultPath: "Available in the Tauri desktop build",
  graphPath: "Available in the Tauri desktop build",
  encryptedAtRest: false,
};

export class MemoryStore {
  private readonly previewEntries = new Map<string, MemoryEntry>();

  get nativeAvailable(): boolean {
    return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  }

  async initialize(): Promise<MemoryStats> {
    if (!this.nativeAvailable) return this.previewStats();
    return invoke<MemoryStats>("memory_initialize");
  }

  async upsert(entry: MemoryEntryInput): Promise<MemoryEntry> {
    if (!this.nativeAvailable) {
      const existing = this.previewEntries.get(entry.id);
      const next = existing ? { ...entry, createdAt: existing.createdAt } : entry;
      this.previewEntries.set(entry.id, next);
      return next;
    }
    return invoke<MemoryEntry>("memory_upsert_entry", { entry });
  }

  async findById(id: string): Promise<MemoryEntry | null> {
    if (!this.nativeAvailable) return this.previewEntries.get(id) ?? null;
    return invoke<MemoryEntry | null>("memory_find_by_id", { id });
  }

  async list(query: MemoryListQuery = {}): Promise<readonly MemoryEntry[]> {
    if (!this.nativeAvailable) {
      return [...this.previewEntries.values()]
        .filter(entry => !query.kind || entry.kind === query.kind)
        .filter(entry => !query.sessionId || entry.sessionId === query.sessionId)
        .sort(sortRecent)
        .slice(0, query.limit ?? 100);
    }
    return invoke<MemoryEntry[]>("memory_list_entries", { query });
  }

  async search(query: string, limit = 30): Promise<readonly MemoryEntry[]> {
    if (!this.nativeAvailable) {
      const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
      return [...this.previewEntries.values()]
        .filter(entry => {
          const haystack = `${entry.normalized} ${entry.content.toLocaleLowerCase()}`;
          return terms.length === 0 || terms.some(term => haystack.includes(term));
        })
        .sort(sortRecent)
        .slice(0, limit);
    }
    return invoke<MemoryEntry[]>("memory_search_entries", { query, limit });
  }

  async related(entryIds: readonly string[], limit = 40): Promise<readonly MemoryEntry[]> {
    if (entryIds.length === 0) return [];
    if (!this.nativeAvailable) {
      const seeds = entryIds.map(id => this.previewEntries.get(id)).filter(Boolean) as MemoryEntry[];
      const seedKeys = new Set(seeds.flatMap(entry => readGraphKeys(entry.metadataJson)));
      return [...this.previewEntries.values()]
        .filter(entry => !entryIds.includes(entry.id))
        .map(entry => ({ entry, overlap: readGraphKeys(entry.metadataJson).filter(key => seedKeys.has(key)).length }))
        .filter(item => item.overlap > 0)
        .sort((left, right) => right.overlap - left.overlap || sortRecent(left.entry, right.entry))
        .slice(0, limit)
        .map(item => item.entry);
    }
    return invoke<MemoryEntry[]>("memory_related_entries", { entryIds, limit });
  }

  async byGraphKeys(graphKeys: readonly string[], requireAll = true, limit = 200): Promise<readonly MemoryEntry[]> {
    const keys = [...new Set(graphKeys.map(key => key.trim()).filter(Boolean))].slice(0, 20);
    if (keys.length === 0) return [];
    if (!this.nativeAvailable) {
      return [...this.previewEntries.values()]
        .map(entry => ({
          entry,
          matches: readGraphKeys(entry.metadataJson).filter(key => keys.includes(key)).length,
        }))
        .filter(item => requireAll ? item.matches === keys.length : item.matches > 0)
        .sort((left, right) => left.entry.createdAt - right.entry.createdAt || left.entry.id.localeCompare(right.entry.id))
        .slice(0, limit)
        .map(item => item.entry);
    }
    return invoke<MemoryEntry[]>("memory_entries_by_graph_keys", { graphKeys: keys, requireAll, limit });
  }

  async setPinned(id: string, pinned: boolean): Promise<void> {
    const updatedAt = Date.now();
    if (!this.nativeAvailable) {
      const current = this.previewEntries.get(id);
      if (current) this.previewEntries.set(id, { ...current, pinned, updatedAt });
      return;
    }
    await invoke("memory_set_pinned", { id, pinned, updatedAt });
  }

  async delete(id: string): Promise<void> {
    if (!this.nativeAvailable) {
      this.previewEntries.delete(id);
      return;
    }
    await invoke("memory_delete_entry", { id });
  }

  async clear(scope: "all" | "turns" | "facts" | "summaries" | "candidates"): Promise<MemoryStats> {
    if (!this.nativeAvailable) {
      if (scope === "all") this.previewEntries.clear();
      else {
        const kindByScope: Record<"turns" | "facts" | "summaries" | "candidates", MemoryEntryKind> = {
          turns: "turn",
          facts: "fact",
          summaries: "summary",
          candidates: "candidate",
        };
        const kind = kindByScope[scope];
        for (const [id, entry] of this.previewEntries) if (entry.kind === kind) this.previewEntries.delete(id);
      }
      return this.previewStats();
    }
    return invoke<MemoryStats>("memory_clear", { scope });
  }

  async openGraph(): Promise<string> {
    if (!this.nativeAvailable) throw new Error("The standalone graph is available in the Tauri desktop build.");
    return invoke<string>("memory_open_graph");
  }

  async openVault(): Promise<string> {
    if (!this.nativeAvailable) throw new Error("The Markdown vault is available in the Tauri desktop build.");
    return invoke<string>("memory_open_vault");
  }

  async syncVault(): Promise<MemoryStats> {
    if (!this.nativeAvailable) return this.previewStats();
    return invoke<MemoryStats>("memory_sync_vault");
  }

  async stats(): Promise<MemoryStats> {
    if (!this.nativeAvailable) return this.previewStats();
    return invoke<MemoryStats>("memory_stats");
  }

  private previewStats(): MemoryStats {
    const entries = [...this.previewEntries.values()];
    return {
      ...EMPTY_STATS,
      total: entries.length,
      turns: entries.filter(entry => entry.kind === "turn").length,
      facts: entries.filter(entry => entry.kind === "fact").length,
      summaries: entries.filter(entry => entry.kind === "summary").length,
      candidates: entries.filter(entry => entry.kind === "candidate").length,
      pinned: entries.filter(entry => entry.pinned).length,
    };
  }
}

function sortRecent(left: MemoryEntry, right: MemoryEntry): number {
  if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
  return right.updatedAt - left.updatedAt;
}

function readGraphKeys(metadataJson: string): string[] {
  try {
    const parsed = JSON.parse(metadataJson) as { graphKeys?: unknown };
    return Array.isArray(parsed.graphKeys)
      ? parsed.graphKeys.filter((value): value is string => typeof value === "string")
      : [];
  } catch {
    return [];
  }
}
