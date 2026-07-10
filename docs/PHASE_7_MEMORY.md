# Phase 7.2 — Structured Memory Stacks, Entity Profiles, and Portable Graph

## Memory layers

Desktop Buddy uses four related memory forms:

1. **Conversation turns** — episodic context, removable separately.
2. **Confirmed facts** — safe, high-confidence durable information.
3. **Review candidates** — useful but uncertain information that is excluded from replies until approved.
4. **Structured records** — facts carrying subject, predicate, object, and optional collection metadata.

## Replacement versus stacking

The system deliberately distinguishes two behaviours.

### Single-value replacement

Facts expected to have one current value retain a stable slot:

```text
My favourite colour is blue.
My favourite colour is green.
```

The second statement updates the favourite-colour slot.

### Multi-value stacking

Lists and profiles use object-specific slots:

```text
Add Naruto to my anime list.
Add Bleach to my anime list.
Add One Piece to my anime list.
```

These produce three records with the shared collection key `collection:user:anime`. They are returned in first-saved order. Saying Naruto again updates the existing Naruto record without duplicating or reordering it.

## Person profiles

Example:

```text
My friend Rahul likes football.
Rahul doesn't like perfume.
He wants to watch One Piece.
```

The first statement establishes the active person `person:rahul`. The second is associated with Rahul when his name is used. The pronoun statement can use the active-person context, but it enters Review because pronoun attribution can be wrong.

Confirmed records share the graph key:

```text
subject:person:rahul
```

A profile query returns every confirmed record connected to that subject, not only the latest keyword match.

## Decision support

Future agent connectors receive a formatted `memoryContext` containing the relevant structured profile. This allows an AI provider to compare a proposed gift, recommendation, plan, or product against likes, dislikes, wants, and explicit avoidances.

The current local demo agent remains conservative:

- direct saved positive match → “reasonably suitable”;
- direct saved conflict → “not suitable”;
- no direct match/conflict → states that the evidence is insufficient and shows the remembered profile.

It does not pretend to perform deeper product reasoning without a connected model.

## Obsidian-compatible output

The generated vault contains:

```text
Desktop Buddy Memory/
├── Facts/
├── Review/
├── Summaries/
├── People/
├── Collections/
├── Topics/
├── Inbox/
├── README.md
├── Desktop Buddy Memory Graph.html
└── memory-graph-data.js
```

- `People/person-rahul.md` contains Rahul's confirmed records in first-saved order.
- `Collections/user-anime.md` contains the numbered Anime stack.
- Fact notes link directly to the appropriate People/Collections hub and generated topic hubs.
- The standalone HTML graph remains separate from Live2D and works when Desktop Buddy is closed.

## Retrieval

Retrieval combines:

- SQLite FTS5;
- lightweight hashed vectors;
- importance, confidence, pinning, and recency;
- graph-neighbour expansion;
- exact graph-key lookup for complete collections and profiles.

## Privacy and safety

Private mode blocks all writes. Passwords, OTPs, API-key values, access tokens, recovery phrases, private-key blocks, and precise-address-like text are skipped before the conversation turn is written. At-rest encryption remains a Phase 9 item.
