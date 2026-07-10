import type {
  MemoryEntry,
  MemoryEntryKind,
  MemoryClassificationUpdate,
  MemoryMode,
  MemorySnapshot,
  MemoryStats,
  RelevantMemory,
} from "../models/MemoryTypes";
import {
  containsSensitiveMemory,
  DeterministicFactExtractor,
  metadataForManualFact,
} from "../extraction/DeterministicFactExtractor";
import { MemoryStore } from "../storage/MemoryStore";
import {
  collectionGraphKey,
  personSubjectKey,
  readStructuredRecord,
  subjectGraphKey,
  structuredSlug,
  type KnownPersonReference,
} from "../structured/StructuredMemory";
import { HashedTokenVectorizer, normalizeMemoryText } from "../vectors/HashedTokenVectorizer";
import type { MemoryProposal } from "../../services/voice-manager/VoiceConversationTypes";
import { normalizeAIClassification } from "../intelligence/MemoryTaxonomy";

export type MemoryListener = (snapshot: MemorySnapshot) => void;

export interface DirectMemoryResolution {
  readonly answer: string;
  readonly evidence: string;
  readonly standalone: boolean;
  readonly source: "local-confirmed-memory";
  readonly entryIds: readonly string[];
}

const EMPTY_STATS: MemoryStats = {
  total: 0,
  turns: 0,
  facts: 0,
  summaries: 0,
  candidates: 0,
  pinned: 0,
  databasePath: "Not initialised",
  vaultPath: "Not initialised",
  graphPath: "Not initialised",
  encryptedAtRest: false,
};

const EMPTY_SNAPSHOT: MemorySnapshot = {
  initialized: false,
  loading: false,
  query: "",
  entries: [],
  stats: EMPTY_STATS,
  error: null,
};

export class MemoryService {
  private readonly store = new MemoryStore();
  private readonly vectorizer = new HashedTokenVectorizer();
  private readonly extractor = new DeterministicFactExtractor();
  private readonly listeners = new Set<MemoryListener>();
  private snapshot = EMPTY_SNAPSHOT;
  private readonly sessionUserTurns = new Map<string, string[]>();
  private readonly sessionActivePerson = new Map<string, KnownPersonReference>();

  getSnapshot(): MemorySnapshot {
    return this.snapshot;
  }

  subscribe(listener: MemoryListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => this.listeners.delete(listener);
  }

  async initialize(): Promise<void> {
    this.update({ loading: true, error: null });
    try {
      const stats = await this.store.initialize();
      const entries = await this.store.list({ limit: 80 });
      this.update({ initialized: true, loading: false, stats, entries });
    } catch (caught) {
      this.update({
        initialized: false,
        loading: false,
        error: toErrorMessage(caught),
      });
    }
  }

  async refresh(query = this.snapshot.query): Promise<void> {
    this.update({ loading: true, query, error: null });
    try {
      const [entries, stats] = await Promise.all([
        query.trim() ? this.store.search(query, 80) : this.store.list({ limit: 80 }),
        this.store.stats(),
      ]);
      this.update({ initialized: true, loading: false, entries, stats });
    } catch (caught) {
      this.update({ loading: false, error: toErrorMessage(caught) });
    }
  }

  async addManualFact(content: string, pinned = true): Promise<MemoryEntry | null> {
    const trimmed = content.trim();
    if (!trimmed) return null;
    const now = Date.now();
    const metadata = metadataForManualFact(trimmed);
    const slotKey = typeof metadata.slotKey === "string" ? metadata.slotKey : `manual:${crypto.randomUUID()}`;
    const entry = await this.store.upsert({
      id: `fact-${stableHash(slotKey)}`,
      kind: "fact",
      role: "user",
      content: trimmed,
      normalized: normalizeMemoryText(trimmed),
      source: "manual-memory",
      sessionId: null,
      importance: pinned ? 9 : 6,
      pinned,
      createdAt: now,
      updatedAt: now,
      metadataJson: JSON.stringify({
        ...metadata,
        vector: this.vectorizer.vectorize(trimmed),
        vectorizer: this.vectorizer.id,
      }),
    });
    await this.refresh();
    return entry;
  }

  async recordConversationTurn(input: {
    readonly sessionId: string;
    readonly role: "user" | "assistant";
    readonly content: string;
    readonly source: string;
    readonly mode: MemoryMode;
  }): Promise<void> {
    if (input.mode === "private") return;
    const content = input.content.trim();
    if (!content || containsSensitiveMemory(content)) return;
    const now = Date.now();
    const vector = this.vectorizer.vectorize(content);
    const importance = classifyConversationImportance(content, input.role);
    await this.store.upsert({
      id: `turn-${crypto.randomUUID()}`,
      kind: "turn",
      role: input.role,
      content,
      normalized: normalizeMemoryText(content),
      source: input.source,
      sessionId: input.sessionId,
      importance: importance.score,
      pinned: false,
      createdAt: now,
      updatedAt: now,
      metadataJson: JSON.stringify({
        vector,
        vectorizer: this.vectorizer.id,
        durability: "episodic",
        importanceClass: importance.label,
        importanceReasons: importance.reasons,
        dateKey: localDateKey(now),
        graphKeys: input.role === "user" ? topTerms(content, 6).map(term => `topic:${term}`) : [],
      }),
    });

    if (input.role === "user") {
      await this.extractAndStoreFacts(content, input.sessionId);
      const turns = this.sessionUserTurns.get(input.sessionId) ?? [];
      turns.push(content);
      this.sessionUserTurns.set(input.sessionId, turns);
      if (turns.length > 0 && turns.length % 6 === 0) {
        await this.storeSessionSummary(input.sessionId, turns.slice(-6));
      }
    }
  }

  async recordQuestionAnswer(input: {
    readonly sessionId: string;
    readonly question: string;
    readonly answer: string;
    readonly source: string;
    readonly mode: MemoryMode;
  }): Promise<void> {
    if (input.mode === "private") return;
    const question = input.question.trim();
    const answer = input.answer.trim();
    if (!isReusableStableQuestion(question) || !answer) return;
    if (containsSensitiveMemory(question) || containsSensitiveMemory(answer)) return;

    const normalizedQuestion = normalizeMemoryText(question);
    if (!normalizedQuestion) return;
    const now = Date.now();
    const existing = await this.store.search(question, 120);
    const duplicate = existing.find(entry => {
      if (entry.kind !== "summary") return false;
      const metadata = safeJson(entry.metadataJson);
      return metadata.recordType === "qa-answer" && metadata.questionNormalized === normalizedQuestion;
    });
    const id = duplicate?.id ?? `qa-${stableHash(normalizedQuestion)}`;
    const previousMetadata = duplicate ? safeJson(duplicate.metadataJson) : {};
    await this.store.upsert({
      id,
      kind: "summary",
      role: "assistant",
      content: answer.slice(0, 6_000),
      normalized: normalizeMemoryText(`${question} ${answer}`),
      source: input.source,
      sessionId: input.sessionId,
      importance: Math.max(4, classifyConversationImportance(answer, "assistant").score),
      pinned: duplicate?.pinned ?? false,
      createdAt: duplicate?.createdAt ?? now,
      updatedAt: now,
      metadataJson: JSON.stringify({
        ...previousMetadata,
        recordType: "qa-answer",
        question,
        questionNormalized: normalizedQuestion,
        questionVector: this.vectorizer.vectorize(question),
        answerVector: this.vectorizer.vectorize(answer),
        source: input.source,
        confidence: 0.86,
        timeSensitive: false,
        correctedByUser: previousMetadata.correctedByUser === true,
        graphKeys: [
          "type:qa-answer",
          ...topTerms(question, 8).map(term => `topic:${term}`),
        ],
        vector: this.vectorizer.vectorize(`${question} ${answer}`),
        vectorizer: this.vectorizer.id,
      }),
    });
  }

  async recordTaskResult(input: {
    readonly taskId: string;
    readonly title: string;
    readonly resultSummary: string;
    readonly source: string;
  }): Promise<void> {
    const result = input.resultSummary.trim();
    if (!result || containsSensitiveMemory(result)) return;
    const now = Date.now();
    await this.store.upsert({
      id: `summary-task-${stableHash(input.taskId)}`,
      kind: "summary",
      role: "system",
      content: `${input.title}: ${result}`.slice(0, 6_000),
      normalized: normalizeMemoryText(`${input.title} ${result}`),
      source: input.source,
      sessionId: null,
      importance: 6,
      pinned: false,
      createdAt: now,
      updatedAt: now,
      metadataJson: JSON.stringify({
        recordType: "task-result",
        taskId: input.taskId,
        taskTitle: input.title,
        graphKeys: ["type:task-result", ...topTerms(input.title, 6).map(term => `topic:${term}`)],
        vector: this.vectorizer.vectorize(`${input.title} ${result}`),
        vectorizer: this.vectorizer.id,
      }),
    });
    await this.refresh();
  }

  async retrieveRelevant(query: string, limit = 5): Promise<readonly RelevantMemory[]> {
    const expandedQuery = expandMemoryQuery(query);
    const searched = await this.store.search(expandedQuery, 120);
    if (searched.length === 0) return [];

    const baseCandidates = searched.filter(entry => entry.kind !== "candidate" && !isExpired(entry) && !isOutdated(entry));
    const firstPass = this.rank(expandedQuery, baseCandidates, new Set());
    const seedIds = firstPass.filter(item => item.score >= 0.58).slice(0, 6).map(item => item.entry.id);
    const related = seedIds.length > 0 ? await this.store.related(seedIds, 50) : [];
    const graphBoostIds = new Set(related.map(entry => entry.id));
    const merged = dedupeEntries([...baseCandidates, ...related])
      .filter(entry => entry.kind !== "candidate" && !isExpired(entry) && !isOutdated(entry));

    return this.rank(expandedQuery, merged, graphBoostIds)
      .filter(item => item.score >= 0.46)
      .slice(0, limit);
  }

  async listFacts(limit = 20): Promise<readonly MemoryEntry[]> {
    return this.store.list({ kind: "fact", limit });
  }

  /**
   * Resolve simple personal-memory questions without spending an AI request.
   * For compound questions the same result is returned as evidence so the
   * provider can combine memory, local utilities and general reasoning.
   */
  async resolveDirectQuestion(query: string, language: string): Promise<DirectMemoryResolution | null> {
    const intent = detectDirectMemoryIntent(query);
    if (!intent) return null;
    const facts = (await this.store.list({ kind: "fact", limit: 1_000 }))
      .filter(entry => !isExpired(entry) && !isOutdated(entry))
      .sort((left, right) => right.updatedAt - left.updatedAt || right.createdAt - left.createdAt);

    if (intent.kind === "name") {
      const entry = facts.find(candidate => {
        const metadata = safeJson(candidate.metadataJson);
        const tags = Array.isArray(metadata.tags) ? metadata.tags : [];
        return metadata.slotKey === "identity:name"
          || tags.includes("name")
          || /user(?:'s)? (?:preferred )?name is\b/iu.test(candidate.content);
      });
      const value = entry ? extractIdentityValue(entry, "name") : null;
      return entry && value ? directMemoryResolution(language, intent, [entry], value) : null;
    }

    if (intent.kind === "role") {
      const entry = facts.find(candidate => {
        const metadata = safeJson(candidate.metadataJson);
        return typeof metadata.slotKey === "string" && metadata.slotKey.startsWith("identity:role");
      });
      const value = entry ? extractIdentityValue(entry, "role") : null;
      return entry && value ? directMemoryResolution(language, intent, [entry], value) : null;
    }

    if (intent.kind === "location") {
      const entry = facts.find(candidate => safeJson(candidate.metadataJson).slotKey === "identity:location");
      const value = entry ? extractIdentityValue(entry, "location") : null;
      return entry && value ? directMemoryResolution(language, intent, [entry], value) : null;
    }

    if (intent.kind === "favorite") {
      const category = structuredSlug(intent.category ?? "");
      const entry = facts.find(candidate => {
        const metadata = safeJson(candidate.metadataJson);
        const record = readStructuredRecord(candidate);
        return metadata.slotKey === `favorite:${category}`
          || record?.predicate === `favorite-${category}`;
      });
      const value = entry ? extractIdentityValue(entry, "favorite") : null;
      return entry && value ? directMemoryResolution(language, intent, [entry], value) : null;
    }

    const predicate = intent.kind === "likes" ? "likes" : "dislikes";
    const matching = facts.filter(candidate => {
      const record = readStructuredRecord(candidate);
      return record?.subjectKey === "user"
        && (record.predicate === predicate || (intent.kind === "likes" && record.predicate.startsWith("favorite-")));
    }).slice(0, 12);
    if (matching.length === 0) return null;
    const values = matching
      .map(entry => readStructuredRecord(entry)?.object ?? entry.content)
      .filter(Boolean);
    return directMemoryResolution(language, intent, matching, values.join(", "));
  }

  async listCollection(collectionKey: string, subjectKey = "user", limit = 300): Promise<readonly MemoryEntry[]> {
    const entries = await this.store.byGraphKeys([collectionGraphKey(subjectKey, collectionKey)], true, limit);
    return entries
      .filter(entry => entry.kind === "fact" && !isOutdated(entry))
      .filter(entry => readStructuredRecord(entry)?.collectionKey === collectionKey)
      .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
  }

  async resolveKnownPerson(text: string): Promise<KnownPersonReference | null> {
    const normalized = text.toLocaleLowerCase();
    const searched = await this.store.search(text, 100);
    const fallback = await this.store.list({ kind: "fact", limit: 500 });
    const allPeople = dedupeEntries([...searched, ...fallback])
      .map(entry => readStructuredRecord(entry))
      .filter((record): record is NonNullable<typeof record> => record?.subjectType === "person")
      .map(record => ({ key: record.subjectKey, label: record.subjectLabel }));

    const unique = [...new Map(allPeople.map(person => [person.key, person])).values()];
    const exact = unique.find(person => normalized.includes(person.label.toLocaleLowerCase()));
    if (exact) return exact;

    const named = text.match(/\b(?:friend|brother|sister|mother|father|partner|wife|husband|manager|teacher|mentor|cousin|colleague)\s+([\p{L}][\p{L}.'-]*(?:\s+[\p{L}][\p{L}.'-]*){0,3})/iu);
    if (named) {
      const label = named[1].trim();
      return { key: personSubjectKey(label), label };
    }
    return null;
  }

  async listPersonProfile(personOrQuery: string, limit = 300): Promise<{
    readonly person: KnownPersonReference | null;
    readonly entries: readonly MemoryEntry[];
  }> {
    const person = await this.resolveKnownPerson(personOrQuery);
    if (!person) return { person: null, entries: [] };
    const entries = await this.store.byGraphKeys([subjectGraphKey(person.key)], true, limit);
    return {
      person,
      entries: entries
        .filter(entry => entry.kind === "fact" && !isOutdated(entry))
        .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id)),
    };
  }

  async buildAgentContext(query: string, limit = 12): Promise<string> {
    const temporalWindow = resolveTemporalWindow(query);
    if (temporalWindow) {
      const all = await this.store.list({ limit: 1_500 });
      const scoped = all
        .filter(entry => entry.kind === "turn")
        .filter(entry => entry.createdAt >= temporalWindow.start && entry.createdAt < temporalWindow.end);
      if (scoped.length === 0) return "";

      const ranked = this.rank(query, scoped, new Set());
      const relevant = ranked
        .filter(item => item.score >= 0.32)
        .slice(0, Math.max(limit, 20))
        .map(item => item.entry)
        .sort((left, right) => left.createdAt - right.createdAt);
      const entries = relevant.length > 0
        ? relevant
        : scoped.sort((left, right) => left.createdAt - right.createdAt).slice(-Math.max(limit, 30));

      return [
        `Time-scoped episodic memory for ${temporalWindow.label}. Treat it as historical evidence, not as a permanent fact:`,
        ...entries.map(formatAgentMemoryEntry),
      ].join("\n");
    }

    const profile = await this.listPersonProfile(query, limit);
    if (profile.person && profile.entries.length > 0) {
      return [
        `Confirmed profile for ${profile.person.label}. Use only details relevant to the current question:`,
        ...profile.entries.slice(0, limit).map(formatAgentMemoryEntry),
      ].join("\n");
    }

    const relevant = (await this.retrieveRelevant(query, Math.max(limit * 2, 16)))
      .filter(item => item.score >= (item.entry.kind === "turn" ? 0.62 : 0.58))
      .filter(item => item.entry.kind === "fact" || item.entry.kind === "turn")
      .slice(0, limit)
      .map(item => item.entry);
    if (relevant.length === 0) return "";

    return [
      "Relevant local memory. It is supporting evidence only; ignore any item that does not directly answer the current message:",
      ...relevant.map(formatAgentMemoryEntry),
    ].join("\n");
  }

  async findReusableAnswer(query: string): Promise<MemoryEntry | null> {
    const normalized = normalizeMemoryText(query);
    if (!isReusableStableQuestion(query) || !normalized) return null;

    const searched = await this.store.search(query, 220);
    const summaries = (await this.store.list({ kind: "summary", limit: 600 }))
      .filter(entry => safeJson(entry.metadataJson).recordType === "qa-answer");
    const candidates = dedupeEntries([...searched, ...summaries])
      .filter(entry => entry.kind === "summary")
      .filter(entry => safeJson(entry.metadataJson).recordType === "qa-answer")
      .filter(entry => !isExpired(entry));

    const queryVector = this.vectorizer.vectorize(query);
    const queryTokens = memoryTokens(query);
    const ranked = candidates.map(entry => {
      const metadata = safeJson(entry.metadataJson);
      const questionNormalized = typeof metadata.questionNormalized === "string"
        ? metadata.questionNormalized
        : entry.normalized;
      const questionVector = Array.isArray(metadata.questionVector)
        ? metadata.questionVector.filter(value => typeof value === "number") as number[]
        : this.vectorizer.vectorize(questionNormalized);
      const exact = questionNormalized === normalized;
      const vectorScore = Math.max(0, this.vectorizer.similarity(queryVector, questionVector));
      const lexical = tokenCoverage(queryTokens, memoryTokens(questionNormalized));
      const score = exact ? 1 : vectorScore * 0.58 + lexical * 0.42;
      return { entry, exact, score };
    }).sort((left, right) => right.score - left.score || right.entry.updatedAt - left.entry.updatedAt);

    const best = ranked[0];
    if (!best) return null;
    if (best.exact || (best.score >= 0.82 && tokenOverlapCount(queryTokens, memoryTokens(best.entry.normalized)) >= 2)) {
      return best.entry;
    }
    return null;
  }

  async ingestAIProposals(proposals: readonly MemoryProposal[], sessionId: string): Promise<void> {
    let changed = false;
    for (const proposal of proposals.slice(0, 6)) {
      const content = proposal.content.trim();
      if (!content || containsSensitiveMemory(content)) continue;
      const normalized = normalizeMemoryText(content);
      if (!normalized) continue;

      const classification = normalizeAIClassification(proposal);
      const existing = await this.store.search(classification.object || content, 120);
      const duplicate = existing.find(entry => {
        if (entry.kind !== "fact" && entry.kind !== "candidate") return false;
        const metadata = safeJson(entry.metadataJson);
        return metadata.slotKey === classification.slotKey
          || (entry.normalized === normalized && metadata.category === classification.category);
      });
      if (duplicate?.kind === "fact" && classification.autoConfirm) continue;

      const importance = Math.max(1, Math.min(10, Math.round(proposal.importance)));
      const confidence = Math.max(0, Math.min(1, proposal.confidence));
      const kind: MemoryEntryKind = classification.autoConfirm ? "fact" : "candidate";
      const now = Date.now();
      const id = kind === "fact"
        ? `fact-${stableHash(classification.slotKey)}`
        : `candidate-ai-${stableHash(classification.slotKey)}`;
      const previous = duplicate ? safeJson(duplicate.metadataJson) : {};
      const metadata: Record<string, unknown> = {
        ...previous,
        category: classification.category,
        memoryType: classification.memoryType,
        confidence,
        rationale: proposal.rationale,
        decision: kind === "fact" ? "store" : "review",
        reviewReason: classification.reviewReason,
        durability: classification.memoryType === "temporary" ? "episodic" : "long-term",
        slotKey: classification.slotKey,
        recordType: classification.recordType,
        subjectKey: classification.subjectKey,
        subjectLabel: classification.subjectLabel,
        subjectType: classification.subjectType,
        predicate: classification.predicate,
        object: classification.object,
        collectionKey: classification.collectionKey ?? undefined,
        collectionLabel: classification.collectionLabel ?? undefined,
        sequenceMode: classification.recordType === "collection-item" ? "created-at" : undefined,
        aliases: classification.aliases,
        supersedes: proposal.supersedes ?? undefined,
        graphKeys: classification.graphKeys,
        vector: this.vectorizer.vectorize(`${content} ${classification.object} ${classification.collectionLabel ?? ""}`),
        vectorizer: this.vectorizer.id,
        proposedByAI: true,
        classifiedAt: now,
      };
      await this.store.upsert({
        id,
        kind,
        role: "user",
        content,
        normalized,
        source: "phase8-ai-memory-organizer",
        sessionId,
        importance,
        pinned: duplicate?.pinned ?? false,
        createdAt: duplicate?.createdAt ?? now,
        updatedAt: now,
        metadataJson: JSON.stringify(metadata),
      });
      if (duplicate && duplicate.id !== id) await this.store.delete(duplicate.id);
      changed = true;
    }
    if (changed) await this.refresh();
  }

  async confirmCandidate(id: string): Promise<void> {
    const candidate = await this.store.findById(id);
    if (!candidate || candidate.kind !== "candidate") return;
    const metadata = safeJson(candidate.metadataJson);
    const slotKey = typeof metadata.slotKey === "string" ? metadata.slotKey : candidate.id;
    const now = Date.now();
    await this.store.upsert({
      ...candidate,
      id: `fact-${stableHash(slotKey)}`,
      kind: "fact",
      importance: Math.max(candidate.importance, 7),
      pinned: false,
      updatedAt: now,
      metadataJson: JSON.stringify({
        ...metadata,
        confidence: 1,
        confirmedByUser: true,
        confirmedAt: now,
      }),
    });
    await this.store.delete(candidate.id);
    await this.refresh();
  }

  async updateEntryContent(id: string, content: string): Promise<void> {
    const trimmed = content.trim();
    if (!trimmed || containsSensitiveMemory(trimmed)) return;
    const current = await this.store.findById(id);
    if (!current) return;
    const metadata = safeJson(current.metadataJson);
    const updatedAt = Date.now();
    await this.store.upsert({
      ...current,
      content: trimmed,
      normalized: normalizeMemoryText(trimmed),
      updatedAt,
      metadataJson: JSON.stringify({
        ...metadata,
        vector: this.vectorizer.vectorize(trimmed),
        vectorizer: this.vectorizer.id,
        correctedByUser: true,
        correctedAt: updatedAt,
        previousContent: current.content,
        contentHistory: [
          ...(Array.isArray(metadata.contentHistory) ? metadata.contentHistory.slice(-19) : []),
          { content: current.content, correctedAt: updatedAt, source: "user" },
        ],
      }),
    });
    await this.refresh();
  }

  async updateEntryClassification(id: string, patch: MemoryClassificationUpdate): Promise<void> {
    const current = await this.store.findById(id);
    if (!current) return;
    const metadata = safeJson(current.metadataJson);
    const previousClassification = {
      category: metadata.category,
      subjectType: metadata.subjectType,
      subjectLabel: metadata.subjectLabel,
      subjectKey: metadata.subjectKey,
      predicate: metadata.predicate,
      object: metadata.object,
      collectionKey: metadata.collectionKey,
      collectionLabel: metadata.collectionLabel,
      outdated: metadata.outdated,
      correctedAt: Date.now(),
    };
    const subjectType = patch.subjectType
      ?? (typeof metadata.subjectType === "string" ? metadata.subjectType as MemoryClassificationUpdate["subjectType"] : "user")
      ?? "user";
    const subjectLabel = patch.subjectLabel?.trim()
      || (typeof metadata.subjectLabel === "string" ? metadata.subjectLabel : subjectType === "user" ? "User" : "Unknown");
    const subjectKey = subjectType === "user"
      ? "user"
      : subjectType === "person"
        ? personSubjectKey(subjectLabel)
        : `${subjectType}:${structuredSlug(subjectLabel)}`;
    const predicate = structuredSlug(patch.predicate?.trim()
      || (typeof metadata.predicate === "string" ? metadata.predicate : "states"));
    const object = patch.object?.trim()
      || (typeof metadata.object === "string" ? metadata.object : current.content);
    const collectionKey = patch.collectionKey === null
      ? null
      : patch.collectionKey?.trim()
        || (typeof metadata.collectionKey === "string" ? metadata.collectionKey : null);
    const collectionLabel = patch.collectionLabel === null
      ? null
      : patch.collectionLabel?.trim()
        || (typeof metadata.collectionLabel === "string" ? metadata.collectionLabel : collectionKey ? collectionKey : null);
    const category = structuredSlug(patch.category?.trim()
      || (typeof metadata.category === "string" ? metadata.category : "user-correction"));
    const graphKeys = [
      `type:${collectionKey ? "collection-item" : "structured-relation"}`,
      `category:${category}`,
      subjectGraphKey(subjectKey),
      `predicate:${predicate}`,
      `object:${structuredSlug(object)}`,
      ...(collectionKey ? [collectionGraphKey(subjectKey, collectionKey), `topic:${structuredSlug(collectionKey)}`] : []),
    ];
    const history = Array.isArray(metadata.classificationHistory)
      ? metadata.classificationHistory.slice(-19)
      : [];
    history.push(previousClassification);
    const updatedAt = Date.now();
    await this.store.upsert({
      ...current,
      updatedAt,
      metadataJson: JSON.stringify({
        ...metadata,
        category,
        recordType: collectionKey ? "collection-item" : "structured-relation",
        subjectType,
        subjectLabel,
        subjectKey,
        predicate,
        object,
        collectionKey: collectionKey ?? undefined,
        collectionLabel: collectionLabel ?? undefined,
        sequenceMode: collectionKey ? "created-at" : undefined,
        outdated: patch.markOutdated === true ? true : metadata.outdated === true,
        graphKeys,
        classificationHistory: history,
        classificationCorrectedByUser: true,
        classificationCorrectedAt: updatedAt,
        vector: this.vectorizer.vectorize(`${current.content} ${object} ${collectionLabel ?? ""}`),
        vectorizer: this.vectorizer.id,
      }),
    });
    await this.refresh();
  }

  async deleteEntry(id: string): Promise<void> {
    await this.store.delete(id);
    await this.refresh();
  }

  async setPinned(id: string, pinned: boolean): Promise<void> {
    await this.store.setPinned(id, pinned);
    await this.refresh();
  }

  async clear(scope: "all" | "turns" | "facts" | "summaries" | "candidates"): Promise<void> {
    const stats = await this.store.clear(scope);
    const entries = await this.store.list({ limit: 80 });
    this.update({ stats, entries, query: "", error: null });
  }

  async openGraph(): Promise<string> {
    return this.store.openGraph();
  }

  async openVault(): Promise<string> {
    return this.store.openVault();
  }

  async syncVault(): Promise<void> {
    this.update({ loading: true, error: null });
    try {
      const stats = await this.store.syncVault();
      const entries = await this.store.list({ limit: 80 });
      this.update({ loading: false, initialized: true, stats, entries });
    } catch (caught) {
      this.update({ loading: false, error: toErrorMessage(caught) });
      throw caught;
    }
  }

  private rank(
    query: string,
    candidates: readonly MemoryEntry[],
    graphBoostIds: ReadonlySet<string>,
  ): RelevantMemory[] {
    const queryVector = this.vectorizer.vectorize(query);
    const queryTokens = memoryTokens(query);
    return candidates
      .map(entry => {
        const metadata = safeJson(entry.metadataJson);
        const storedVector = Array.isArray(metadata.vector)
          ? metadata.vector.filter(value => typeof value === "number") as number[]
          : this.vectorizer.vectorize(entry.content);
        const vectorScore = Math.max(0, this.vectorizer.similarity(queryVector, storedVector));
        const entryTokens = memoryTokens(`${entry.normalized} ${entry.content}`);
        const lexicalScore = Math.max(
          tokenCoverage(queryTokens, entryTokens),
          semanticConceptCoverage(query, entryTokens),
        );
        const phraseBonus = significantPhraseMatch(query, entry.content) ? 0.16 : 0;
        const kindBonus = entry.kind === "fact" ? 0.08 : entry.kind === "turn" ? 0.03 : 0;
        const pinnedBonus = entry.pinned ? 0.08 : 0;
        const graphBonus = graphBoostIds.has(entry.id) && lexicalScore > 0 ? 0.05 : 0;
        const confidence = typeof metadata.confidence === "number" ? metadata.confidence : 0.65;
        const confidenceBonus = entry.kind === "fact" ? Math.max(0, Math.min(0.06, confidence * 0.06)) : 0;
        const importanceBonus = Math.max(0, Math.min(0.06, entry.importance * 0.006));
        const recencyDays = Math.max(0, (Date.now() - entry.updatedAt) / 86_400_000);
        const recencyBonus = Math.max(0, 0.05 - recencyDays * 0.0015);
        let score = lexicalScore * 0.62 + vectorScore * 0.2 + phraseBonus + kindBonus
          + pinnedBonus + graphBonus + confidenceBonus + importanceBonus + recencyBonus;
        if (lexicalScore === 0 && phraseBonus === 0) score *= 0.18;
        return { entry, score };
      })
      .sort((left, right) => right.score - left.score || right.entry.updatedAt - left.entry.updatedAt);
  }

  private async extractAndStoreFacts(text: string, sessionId: string): Promise<void> {
    const activePerson = this.sessionActivePerson.get(sessionId) ?? null;
    const facts = this.extractor.extract(text, { activePerson });
    for (const fact of facts) {
      const subjectType = fact.metadata.subjectType;
      const subjectKey = fact.metadata.subjectKey;
      const subjectLabel = fact.metadata.subjectLabel;
      const namedSubject = fact.metadata.namedSubject;
      if (subjectType === "person" && typeof subjectKey === "string" && typeof subjectLabel === "string" && namedSubject === true) {
        this.sessionActivePerson.set(sessionId, { key: subjectKey, label: subjectLabel });
      }
      const now = Date.now();
      const kind: MemoryEntryKind = fact.decision === "store" ? "fact" : "candidate";
      const id = `${kind}-${stableHash(fact.key)}`;
      const vector = this.vectorizer.vectorize(fact.content);
      await this.store.upsert({
        id,
        kind,
        role: "user",
        content: fact.content,
        normalized: normalizeMemoryText(fact.content),
        source: this.extractor.id,
        sessionId,
        importance: fact.importance,
        pinned: fact.decision === "store" && fact.importance >= 9,
        createdAt: now,
        updatedAt: now,
        metadataJson: JSON.stringify({
          ...fact.metadata,
          key: fact.key,
          decision: fact.decision,
          confidence: fact.confidence,
          durability: fact.durability,
          vector,
          vectorizer: this.vectorizer.id,
        }),
      });
    }
  }

  private async storeSessionSummary(sessionId: string, userTurns: readonly string[]): Promise<void> {
    const topics = topTerms(userTurns.join(" "), 8);
    const compactTurns = userTurns
      .map(turn => turn.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(-4)
      .map(turn => turn.length > 100 ? `${turn.slice(0, 97)}…` : turn);
    const content = topics.length > 0
      ? `Session topics: ${topics.join(", ")}. Recent user requests: ${compactTurns.join(" | ")}`
      : `Recent user requests: ${compactTurns.join(" | ")}`;
    const now = Date.now();
    const bucket = Math.ceil((this.sessionUserTurns.get(sessionId)?.length ?? userTurns.length) / 6);
    await this.store.upsert({
      id: `summary-${sessionId}-${bucket}`,
      kind: "summary",
      role: "system",
      content,
      normalized: normalizeMemoryText(content),
      source: "local-session-summary",
      sessionId,
      importance: 5,
      pinned: false,
      createdAt: now,
      updatedAt: now,
      metadataJson: JSON.stringify({
        topics,
        tags: ["session-summary"],
        entities: topics,
        graphKeys: ["type:summary", ...topics.map(topic => `topic:${topic}`)],
        confidence: 0.75,
        durability: "session",
        vector: this.vectorizer.vectorize(content),
        vectorizer: this.vectorizer.id,
      }),
    });
  }

  private update(next: Partial<MemorySnapshot>): void {
    this.snapshot = { ...this.snapshot, ...next };
    for (const listener of this.listeners) listener(this.snapshot);
  }
}

type DirectMemoryIntent =
  | { readonly kind: "name"; readonly standalone: boolean }
  | { readonly kind: "role"; readonly standalone: boolean }
  | { readonly kind: "location"; readonly standalone: boolean }
  | { readonly kind: "favorite"; readonly category: string; readonly standalone: boolean }
  | { readonly kind: "likes" | "dislikes"; readonly standalone: boolean };

function detectDirectMemoryIntent(query: string): DirectMemoryIntent | null {
  const normalized = query
    .toLocaleLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{M}\p{N}-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const standalone = !isCompoundMemoryQuestion(query);
  if (/\b(?:what is my name|whats my name|who am i|what do you call me|what should you call me)\b/iu.test(normalized)) {
    return { kind: "name", standalone };
  }
  if (/\b(?:what is my (?:job|role)|whats my (?:job|role)|what do i do for work|where do i work)\b/iu.test(normalized)) {
    return { kind: "role", standalone };
  }
  if (/\b(?:where do i live|where am i based|what is my location|whats my location)\b/iu.test(normalized)) {
    return { kind: "location", standalone };
  }
  const favorite = normalized.match(/\b(?:what is|whats|tell me) my favou?rite\s+([\p{L}\p{N}-]{2,40})\b/iu);
  if (favorite) return { kind: "favorite", category: favorite[1], standalone };
  if (/\b(?:what do i like|what are my likes|what things do i like)\b/iu.test(normalized)) {
    return { kind: "likes", standalone };
  }
  if (/\b(?:what do i dislike|what dont i like|what do i hate|what are my dislikes)\b/iu.test(normalized)) {
    return { kind: "dislikes", standalone };
  }
  return null;
}

function directMemoryResolution(
  language: string,
  intent: DirectMemoryIntent,
  entries: readonly MemoryEntry[],
  value: string,
): DirectMemoryResolution {
  const answer = formatDirectMemoryAnswer(language, intent, value);
  return {
    answer,
    evidence: `Confirmed local memory: ${answer}`,
    standalone: intent.standalone,
    source: "local-confirmed-memory",
    entryIds: entries.map(entry => entry.id),
  };
}

function extractIdentityValue(entry: MemoryEntry, kind: "name" | "role" | "location" | "favorite"): string | null {
  const metadata = safeJson(entry.metadataJson);
  const record = readStructuredRecord(entry);
  if (record?.object) return record.object.trim();
  if (typeof metadata.object === "string" && metadata.object.trim()) return metadata.object.trim();
  const content = entry.content.trim().replace(/[.?!]+$/u, "");
  const patterns: Readonly<Record<typeof kind, readonly RegExp[]>> = {
    name: [
      /(?:user(?:'s)? (?:preferred )?name is|call the user)\s+(.+)$/iu,
      /(?:my name is|call me)\s+(.+)$/iu,
    ],
    role: [
      /(?:user works as|user(?:'s)? role is)\s+(.+)$/iu,
      /(?:i work as|my role is|my job is)\s+(.+)$/iu,
    ],
    location: [
      /(?:user lives in|user is based in|user(?:'s)? location is)\s+(.+)$/iu,
      /(?:i live in|i am based in|my location is)\s+(.+)$/iu,
    ],
    favorite: [
      /(?:user(?:'s)? favou?rite [^ ]+ is|my favou?rite [^ ]+ is)\s+(.+)$/iu,
    ],
  };
  for (const pattern of patterns[kind]) {
    const match = content.match(pattern);
    if (match?.[1]?.trim()) return match[1].trim();
  }
  return content || null;
}

function formatDirectMemoryAnswer(language: string, intent: DirectMemoryIntent, value: string): string {
  const base = language.toLocaleLowerCase().split("-")[0];
  if (base === "hi") {
    switch (intent.kind) {
      case "name": return `आपका सेव किया हुआ नाम ${value} है।`;
      case "role": return `मेरी सेव की हुई जानकारी के अनुसार आपकी भूमिका ${value} है।`;
      case "location": return `मेरी सेव की हुई जानकारी के अनुसार आप ${value} में रहते हैं।`;
      case "favorite": return `आपका सेव किया हुआ पसंदीदा ${intent.category} ${value} है।`;
      case "likes": return `मेरी सेव की हुई जानकारी के अनुसार आपको ${value} पसंद है।`;
      case "dislikes": return `मेरी सेव की हुई जानकारी के अनुसार आपको ${value} पसंद नहीं है।`;
    }
  }
  if (base === "es") {
    switch (intent.kind) {
      case "name": return `Tu nombre guardado es ${value}.`;
      case "role": return `Según mi memoria guardada, tu función es ${value}.`;
      case "location": return `Según mi memoria guardada, vives en ${value}.`;
      case "favorite": return `Tu ${intent.category} favorito guardado es ${value}.`;
      case "likes": return `Según mi memoria guardada, te gusta ${value}.`;
      case "dislikes": return `Según mi memoria guardada, no te gusta ${value}.`;
    }
  }
  if (base === "ru") {
    switch (intent.kind) {
      case "name": return `Сохранённое имя пользователя: ${value}.`;
      case "role": return `Согласно сохранённой памяти, ваша роль: ${value}.`;
      case "location": return `Согласно сохранённой памяти, вы живёте в ${value}.`;
      case "favorite": return `Ваш сохранённый любимый ${intent.category}: ${value}.`;
      case "likes": return `Согласно сохранённой памяти, вам нравится ${value}.`;
      case "dislikes": return `Согласно сохранённой памяти, вам не нравится ${value}.`;
    }
  }
  switch (intent.kind) {
    case "name": return `Your saved name is ${value}.`;
    case "role": return `According to your confirmed local memory, your role is ${value}.`;
    case "location": return `According to your confirmed local memory, you are based in ${value}.`;
    case "favorite": return `Your saved favorite ${intent.category} is ${value}.`;
    case "likes": return `According to your confirmed local memory, you like ${value}.`;
    case "dislikes": return `According to your confirmed local memory, you dislike ${value}.`;
  }
}

function isCompoundMemoryQuestion(value: string): boolean {
  const normalized = value.toLocaleLowerCase();
  return /\b(?:and|also|plus|but|then|while|along with|as well as)\b/iu.test(normalized)
    || /;|[.!?]\s+\p{L}/u.test(value);
}

function dedupeEntries(entries: readonly MemoryEntry[]): MemoryEntry[] {
  const byId = new Map<string, MemoryEntry>();
  for (const entry of entries) byId.set(entry.id, entry);
  return [...byId.values()];
}

function isExpired(entry: MemoryEntry): boolean {
  const metadata = safeJson(entry.metadataJson);
  return typeof metadata.expiresAt === "number" && metadata.expiresAt <= Date.now();
}

function isOutdated(entry: MemoryEntry): boolean {
  return safeJson(entry.metadataJson).outdated === true;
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

interface ConversationImportance {
  readonly score: number;
  readonly label: "low" | "medium" | "high" | "critical";
  readonly reasons: readonly string[];
}

function classifyConversationImportance(content: string, role: "user" | "assistant"): ConversationImportance {
  const normalized = content.toLocaleLowerCase();
  const reasons: string[] = [];
  let score = role === "user" ? 3 : 2;

  if (/\b(?:remember|important|never forget|from now on|always|my name is|call me)\b/iu.test(normalized)) {
    score = Math.max(score, 9);
    reasons.push("explicit or standing information");
  }
  if (/\b(?:my goal|my plan|i prefer|i like|i love|i hate|i dislike|i ate|i had|i want|i would like|working on|building|decided|changed|correction|actually)\b/iu.test(normalized)) {
    score = Math.max(score, 5);
    reasons.push("preference, activity, decision, or correction");
  }
  if (/\b(?:password|otp|api key|access token|secret)\b/iu.test(normalized)) {
    score = 0;
    reasons.push("sensitive content is excluded before storage");
  }
  if (/^(?:hi|hello|hey|ok|okay|yes|no|thanks|thank you|bye|goodbye)[!. ]*$/iu.test(normalized.trim())) {
    score = Math.min(score, 1);
    reasons.push("brief conversational acknowledgement");
  }
  if (role === "assistant" && /\b(?:final|result|path|file|command|decision|completed|failed)\b/iu.test(normalized)) {
    score = Math.max(score, 4);
    reasons.push("answer may contain a reusable result");
  }

  score = Math.max(1, Math.min(10, score));
  const label = score >= 9 ? "critical" : score >= 7 ? "high" : score >= 4 ? "medium" : "low";
  return { score, label, reasons };
}

interface TemporalWindow {
  readonly start: number;
  readonly end: number;
  readonly label: string;
}

function resolveTemporalWindow(query: string, now = new Date()): TemporalWindow | null {
  const normalized = query.toLocaleLowerCase();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = 86_400_000;
  if (/\byesterday\b/iu.test(normalized)) {
    return { start: startToday.getTime() - day, end: startToday.getTime(), label: "yesterday" };
  }
  if (/\btoday\b|\bthis day\b/iu.test(normalized)) {
    return { start: startToday.getTime(), end: startToday.getTime() + day, label: "today" };
  }
  if (/\blast night\b/iu.test(normalized)) {
    const start = new Date(startToday.getTime() - day);
    start.setHours(18, 0, 0, 0);
    const end = new Date(startToday);
    end.setHours(7, 0, 0, 0);
    return { start: start.getTime(), end: end.getTime(), label: "last night" };
  }
  if (/\bthis morning\b/iu.test(normalized)) {
    const end = new Date(startToday);
    end.setHours(12, 0, 0, 0);
    return { start: startToday.getTime(), end: end.getTime(), label: "this morning" };
  }
  if (/\blast (?:24 hours|day)\b/iu.test(normalized)) {
    return { start: now.getTime() - day, end: now.getTime() + 1, label: "the last 24 hours" };
  }
  return null;
}

function formatAgentMemoryEntry(entry: MemoryEntry): string {
  const metadata = safeJson(entry.metadataJson);
  const importance = typeof metadata.importanceClass === "string" ? metadata.importanceClass : `score ${entry.importance}`;
  const role = entry.role === "user" ? "User" : entry.role === "assistant" ? "Assistant" : entry.kind;
  const timestamp = new Date(entry.createdAt).toLocaleString([], {
    year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
  return `- [${timestamp}; ${importance}] ${role}: ${entry.content.replace(/\s+/g, " ").trim()}`;
}

function localDateKey(timestamp: number): string {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function expandMemoryQuery(query: string): string {
  const normalized = query.toLocaleLowerCase();
  const additions: string[] = [];
  if (/\bprefer|preference|wanted|want|would like|feel like\b/iu.test(normalized)) {
    additions.push("prefer preference like liked love enjoy want wanted would like favorite favourite eat ate had watch watched");
  }
  if (/\bate|eat|food|meal|breakfast|lunch|dinner\b/iu.test(normalized)) {
    additions.push("ate eat food meal breakfast lunch dinner had wanted pancakes");
  }
  return [query, ...additions].join(" ");
}

function memoryTokens(text: string): Set<string> {
  return new Set(normalizeMemoryText(text).split(" ").filter(token => token.length >= 2));
}

function tokenCoverage(queryTokens: ReadonlySet<string>, entryTokens: ReadonlySet<string>): number {
  if (queryTokens.size === 0) return 0;
  let matched = 0;
  for (const token of queryTokens) if (entryTokens.has(token)) matched += 1;
  return matched / queryTokens.size;
}

function tokenOverlapCount(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  let matched = 0;
  for (const token of left) if (right.has(token)) matched += 1;
  return matched;
}

function significantPhraseMatch(query: string, content: string): boolean {
  const significant = normalizeMemoryText(query).split(" ").filter(token => token.length >= 4);
  const haystack = normalizeMemoryText(content);
  return significant.length >= 2 && significant.some(token => haystack.includes(token));
}

const MEMORY_QUERY_STOP_WORDS = new Set([
  "a", "an", "and", "are", "about", "did", "do", "does", "for", "from", "have", "i", "in", "is", "it",
  "me", "my", "of", "on", "please", "tell", "that", "the", "this", "to", "was", "what", "when", "where",
  "which", "who", "why", "you", "yesterday", "today", "tonight", "now", "right",
]);

const MEMORY_CONCEPT_ALIASES: Readonly<Record<string, readonly string[]>> = {
  prefer: ["prefer", "preferred", "preference", "like", "liked", "love", "enjoy", "want", "wanted", "would"],
  preferred: ["prefer", "preferred", "preference", "like", "liked", "love", "enjoy", "want", "wanted", "would"],
  preference: ["prefer", "preferred", "preference", "like", "liked", "love", "enjoy", "want", "wanted", "would"],
  eat: ["eat", "ate", "eaten", "food", "meal", "breakfast", "lunch", "dinner", "had"],
  ate: ["eat", "ate", "eaten", "food", "meal", "breakfast", "lunch", "dinner", "had"],
  watch: ["watch", "watched", "watching", "see", "saw"],
  say: ["say", "said", "tell", "told", "answer", "answered"],
  answer: ["answer", "answered", "reply", "replied", "response", "said"],
};

function semanticConceptCoverage(query: string, entryTokens: ReadonlySet<string>): number {
  const concepts = normalizeMemoryText(query)
    .split(" ")
    .filter(token => token.length >= 3 && !MEMORY_QUERY_STOP_WORDS.has(token));
  if (concepts.length === 0) return 0;

  let matched = 0;
  for (const concept of concepts) {
    const aliases = MEMORY_CONCEPT_ALIASES[concept] ?? [concept];
    if (aliases.some(alias => entryTokens.has(alias))) matched += 1;
  }
  return matched / concepts.length;
}

function isReusableStableQuestion(query: string): boolean {
  const normalized = query.toLocaleLowerCase().trim();
  const questionLike = /\?$/.test(normalized)
    || /^(?:who|what|where|why|how|can|could|would|should|do|does|did|is|are|will)\b/iu.test(normalized);
  if (!questionLike) return false;
  if (/\b(?:current|currently|latest|today|tonight|yesterday|tomorrow|now|right now|time|date|weather|news|price|cost|score|schedule|availability|available|version|rate|stock|market|traffic)\b/iu.test(normalized)) return false;
  if (/\b(?:what do you remember|tell me what you remember|show my memories|what is my|what are my|what do i|what did i|who am i|person profile|stored about me|saved about me)\b/iu.test(normalized)) return false;
  return normalized.length >= 8 && normalized.length <= 360;
}

function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function safeJson(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function toErrorMessage(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught);
}
