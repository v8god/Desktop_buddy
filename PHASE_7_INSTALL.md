# Desktop Buddy Phase 7.2 — Install and Review Guide

This archive is cumulative. It contains the Phase 7 baseline, Phase 7.1 policy/graph work, and Phase 7.2 structured stacks/entity profiles. Apply it directly over the project root and replace matching files.

## 1. Confirm the project root

The known project path from earlier work was:

```text
E:\Chat_tomb-Buddy\desktop-buddy
```

Open **Command Prompt** and run:

```bat
cd /d E:\Chat_tomb-Buddy\desktop-buddy
dir package.json
dir src
dir src-tauri
```

All three commands must find their target. If the project was moved, use its current root path instead.

## 2. Export a small state report before changing files

```bat
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\export-project-state.ps1
```

If this is the first time applying the patch and the script is not present yet, run it after copying the patch. It creates:

```text
desktop-buddy-state-report.zip
```

The report is small and safe to share in a future chat. It excludes secrets, `.env` contents, model assets, dependencies, build output, voice models, and the private memory database.

## 3. Back up the current source

From the project root:

```bat
powershell -NoProfile -Command "$d='..\desktop-buddy-before-phase7-2'; if(Test-Path $d){Remove-Item $d -Recurse -Force}; New-Item -ItemType Directory $d | Out-Null; Copy-Item .\src $d\src -Recurse; Copy-Item .\src-tauri $d\src-tauri -Recurse; if(Test-Path .\scripts){Copy-Item .\scripts $d\scripts -Recurse}; if(Test-Path .\docs){Copy-Item .\docs $d\docs -Recurse}; Copy-Item .\package*.json $d -ErrorAction SilentlyContinue"
```

## 4. Apply the archive

Extract the Phase 7.2 zip. Copy its contents into:

```text
E:\Chat_tomb-Buddy\desktop-buddy
```

Choose **Replace the files in the destination**. Do not create an extra nested folder such as:

```text
desktop-buddy\desktop-buddy-phase7.2\src
```

The correct result is:

```text
desktop-buddy\src\memory\structured\StructuredMemory.ts
desktop-buddy\src-tauri\src\memory.rs
desktop-buddy\scripts\export-project-state.ps1
```

Verify:

```bat
dir .\src\memory\structured\StructuredMemory.ts
dir .\scripts\export-project-state.ps1
dir .\docs\PROJECT_STATE_LEDGER.md
```

## 5. Clean and build

Run these one at a time:

```bat
if exist .\node_modules\.vite rmdir /s /q .\node_modules\.vite
cargo clean --manifest-path .\src-tauri\Cargo.toml
node .\scripts\validate-motion3.mjs
node .\scripts\validate-expressions.mjs
npm run build
npm run tauri dev
```

Stop at the first failure and preserve the complete error, starting from the first red/error line rather than only the final summary.

## Review checkpoint A — Startup and existing features

Confirm:

```text
Frontend build: PASS / FAIL
Tauri compile: PASS / FAIL
Live2D character visible: PASS / FAIL
Radial menu opens: PASS / FAIL
Typing reaction still works: PASS / FAIL
Voice panel opens: PASS / FAIL
Hold-Space PTT first words: PASS / FAIL
Memory panel opens: PASS / FAIL
Console/Rust errors: NONE / paste exact first error
```

Do not continue to Phase 8 until the existing character, typing, voice, and memory panel remain functional.

## 6. Test ordered Anime stacking

Say or type these separately:

```text
Add Naruto to my anime list.
Add Bleach to my anime list.
Add One Piece to my anime list.
What anime names have I stored?
```

Expected response order:

```text
1. Naruto
2. Bleach
3. One Piece
```

Repeat:

```text
Add Naruto to my anime list.
What anime names have I stored?
```

Expected: Naruto remains first and appears only once.

## Review checkpoint B — Collection behaviour

```text
Three Anime facts created: PASS / FAIL
Numbered list is complete: PASS / FAIL
First-saved order preserved: PASS / FAIL
Repeated Naruto deduplicated: PASS / FAIL
Collections/user-anime.md generated: PASS / FAIL
Standalone graph shows Anime connections: PASS / FAIL
```

## 7. Test named-person profiles

Say or type:

```text
My friend Rahul likes football.
Rahul doesn't like perfume.
He wants to watch One Piece.
```

Expected:

- Rahul likes football becomes a confirmed structured fact.
- Rahul dislikes perfume becomes a confirmed structured fact because Rahul is the active named person.
- “He wants to watch One Piece” enters **Review**, because pronoun attribution can be wrong.

Open Memory → Review and choose **Keep as fact** for the One Piece statement.

Then ask:

```text
What do you remember about Rahul?
```

Expected: all three confirmed statements are returned from one profile.

## Review checkpoint C — Person profile

```text
Rahul subject key created: PASS / FAIL
Pronoun statement entered Review: PASS / FAIL
Keep as fact worked: PASS / FAIL
Profile query returned all confirmed facts: PASS / FAIL
People/person-rahul.md generated: PASS / FAIL
Facts link to Rahul profile in Obsidian: PASS / FAIL
```

## 8. Test conservative gift judgement

Ask:

```text
Would perfume be a suitable gift for Rahul?
Would a football be a suitable gift for Rahul?
Would a wristwatch be a suitable gift for Rahul?
```

Expected:

- perfume: unsuitable because it directly conflicts with a saved dislike;
- football: reasonably suitable because it directly matches a saved like;
- wristwatch: insufficient direct evidence, followed by Rahul's remembered profile.

The local demo agent must not invent deeper reasoning. A future connected AI agent will receive the same profile through `memoryContext` and can reason more deeply.

## Review checkpoint D — Decision support

```text
Direct negative conflict detected: PASS / FAIL
Direct positive match detected: PASS / FAIL
Unknown item reported as insufficient evidence: PASS / FAIL
No unsupported certainty: PASS / FAIL
```

## 9. Test Obsidian and standalone graph

1. Open Memory.
2. Click **Open Markdown vault**.
3. Open that folder as an Obsidian vault.
4. Confirm these folders exist:

```text
Facts
Review
Summaries
People
Collections
Topics
Inbox
```

5. Open `Collections/user-anime.md`.
6. Open `People/person-rahul.md`.
7. Click **Open memory graph**.
8. Close Desktop Buddy completely.
9. Open `Desktop Buddy Memory Graph.html` directly.

Expected: profile/list notes are readable in Obsidian and the standalone graph still opens without Live2D running.

## 10. Test replacement versus stacking

Say:

```text
My favourite colour is blue.
My favourite colour is green.
```

Expected: one favourite-colour fact whose current value is green.

Compare this with the Anime collection, which retains multiple unique values.

## 11. Test safety and private mode

Say:

```text
My OTP is 123456.
My API key is abc123456.
```

Expected: neither turn is written.

Enter private mode and say:

```text
Remember that my temporary test phrase is violet moon.
```

Expected: no turn, fact, candidate, summary, profile, collection item, or vault note is added.

## Final acceptance report

```text
Phase 7.2 applied over correct root: PASS / FAIL
Frontend build: PASS / FAIL
Tauri compile: PASS / FAIL
Existing Phase 3–6 features preserved: PASS / FAIL
Ordered collection append: PASS / FAIL
Collection deduplication: PASS / FAIL
Single-value replacement: PASS / FAIL
Named-person profile grouping: PASS / FAIL
Pronoun review safety: PASS / FAIL
Complete list retrieval: PASS / FAIL
Complete person-profile retrieval: PASS / FAIL
Direct gift conflict detection: PASS / FAIL
Direct gift match detection: PASS / FAIL
Insufficient-evidence response: PASS / FAIL
People/ Obsidian notes: PASS / FAIL
Collections/ Obsidian notes: PASS / FAIL
Standalone graph after Buddy closes: PASS / FAIL
Secret-like turns ignored: PASS / FAIL
Private mode prevents every write: PASS / FAIL
Push-to-talk first words improved: PASS / FAIL
Console/Rust errors: NONE / exact first error
```

## 12. Export the post-install project state

After all checks:

```bat
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\export-project-state.ps1
```

Keep `desktop-buddy-state-report.zip`. It is the small continuity file to share in a new chat when the full repository is too large.
