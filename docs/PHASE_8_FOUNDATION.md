# Phase 8 — Personality, reactions, intelligent memory, and task monitoring

## Scope of this Phase 8 foundation

This phase connects the secure provider layer to four user-visible systems:

1. an editable character personality;
2. validated AI-selected character reactions;
3. AI-assisted memory classification;
4. a persistent task monitor and task-event system.

It deliberately does not provide unrestricted tools or autonomous computer control. Those capabilities remain behind later connector, permission, sandbox, and action phases.

## 1. Personality engine

The factory profiles are ordinary source-controlled JSON files:

```text
src/config/personalities/female.default.json
src/config/personalities/male.default.json
```

The female factory profile is the requested confident, slightly flirtatious, cold/tsundere style. The male profile is separate and uses a restrained “cool rival” style.

The Settings panel allows the active profile to edit:

- display name and description;
- confidence;
- warmth;
- flirtiness;
- teasing;
- strictness;
- tsundere level;
- humour;
- formality;
- behaviour switches;
- free-form system rules.

Saving creates a runtime override for the active gender. Reset removes that override and reloads the factory JSON. Resetting personality does not delete memory, tasks, providers, or voice settings.

Editing a factory JSON file changes the default after rebuilding the application.

## 2. Structured AI response envelope

For normal provider replies, Desktop Buddy requests a JSON object conceptually shaped as:

```json
{
  "reply": "The user-visible answer",
  "reaction": {
    "mood": "amused",
    "intensity": 0.35,
    "expressionId": "soft_smile",
    "motionStateId": "happy"
  },
  "memoryProposals": [],
  "taskIntent": null
}
```

The parser accepts only approved moods, expressions, and high-level motion states. It clamps intensity and ignores invalid values. If a provider returns ordinary text instead of JSON, the text still becomes the reply and no reaction/task/memory proposal is trusted.

The provider cannot send arbitrary code, arbitrary Live2D parameters, file paths, or shell commands through this envelope.

## 3. Character reaction policy

Accepted reactions are emitted through the existing animation engine. Examples include neutral, happy, amused, curious, annoyed, sad, surprised, embarrassed, proud, sleepy, and focused.

Typing remains the visible full-body priority. If the user types while the buddy is speaking, the typing motion and keyboard prop remain visible while mouth/speech activity continues. A pending AI reaction may be applied after typing ends.

Strong reactions are intentionally discouraged in the prompt. The application still validates the selected state locally.

## 4. AI-assisted memory organisation

The deterministic memory engine remains the authority for explicit collections, person profiles, corrections, episodic turns, and exact review actions.

The AI may additionally propose a small number of structured memories. Each proposal contains:

- content;
- category;
- importance from 1–10;
- confidence from 0–1;
- rationale.

Desktop Buddy then applies local rules:

- secret-like content is discarded;
- exact duplicates are discarded;
- at most four proposals are considered;
- high-confidence, high-importance durable facts may be confirmed;
- uncertain or temporary statements enter Review;
- the user can edit, approve, dismiss, or delete them through the existing Memory panel.

The AI is not given unrestricted direct database writes.

## 5. Persistent task model

Task states are:

```text
created
queued
running
waiting-for-user
paused
completed
failed
cancelled
interrupted
```

Invalid state transitions are rejected. Every task may include a source, agent identity, progress, current step, priority, parent ID, result summary, error information, and metadata.

Task data is stored in:

```text
<Tauri application data>/tasks/desktop-buddy-tasks.sqlite3
```

SQLite uses WAL mode and a separate task-event table.

On startup, queued/running/waiting tasks left by a closed Desktop Buddy are marked interrupted rather than falsely displayed as still running.

## 6. Task Monitor

The radial Tasks action opens a monitor showing:

- active, waiting, completed, and failed counts;
- task status and progress;
- current step;
- recent event timeline;
- result or error summary;
- pause/resume;
- approve/reject;
- retry;
- cancel/delete;
- clear completed.

Three simulations are included:

- successful multi-step task;
- approval-required task;
- intentional failure task.

They validate the monitor without relying on a real external agent.

## 7. Provider and AI task activity

Each routed provider request creates a short-lived conversation task. It records provider selection/generation progress and completes or fails with the request.

When the AI identifies a genuine multi-step task intent, it may create a separate proposal. By default, that proposal waits for user approval. No tool execution occurs merely because the AI proposed a task.

## Phase 8 continuation

The current foundation is ready for later Phase 8 increments such as richer parent/child visualisation, dependencies, task result files, notification preferences, and executor capability controls. Real agent connectors remain Phase Alpha; autonomous planning and tool execution remain later protected phases.
