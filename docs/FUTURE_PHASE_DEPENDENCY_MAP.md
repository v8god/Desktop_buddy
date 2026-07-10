# Future Phase Dependency Map

This document prevents future work from guessing which files own a feature.

## Phase Alpha — agent connector foundation — IMPLEMENTED

Implemented under `src/agents/`:

- provider-neutral manifest and connector interfaces;
- capability registry and lookup;
- scoped configuration/credential boundary;
- health checks;
- normalized streaming task events;
- timeout, cancellation and concurrency isolation;
- TaskService bridge;
- easy function-based registration;
- deterministic runtime self-test.

The production adapter to the Tauri secret backend and actual process sandbox enforcement remain Phase Delta/backend work.

## Phase Gamma — planning and multi-agent runtime — IMPLEMENTED FOUNDATION

Implemented under `src/agents/planning/`:

- validated dependency-aware plans;
- capability/health/load routing;
- bounded parallel delegation;
- persistent parent tasks and connector subtasks;
- dependency-result propagation;
- bounded retry and compatible-connector fallback;
- optional-step continuation;
- cancellation and cycle rejection;
- deterministic runtime self-test.

Production AI-generated plans remain gated: later planners must emit this validated format and cannot invent tools or permissions.

## Phase Delta — permissions and sandbox

Build new permission types/services and connect them to:

- provider execution;
- memory scopes;
- future file/browser/shell tools;
- Tauri command allowlists;
- task approvals and audit events.

Backend source outside this uploaded ZIP will be mandatory for this phase.

## Phase Epsilon — computer/application control

Current frontend dependencies:

- `src/app/window/DesktopWindowService.ts`
- `src/services/desktop-hooks/*`
- `src/tasks/*`
- `src/animation/runtime/DesktopBuddyAnimationEngine.ts`

Required non-`src` backend capabilities:

- screenshots and active-window metadata;
- explicit keyboard/mouse tools;
- browser/application connectors;
- file and shell tools;
- permission and audit enforcement.

External ChatGPT/Claude completion monitoring belongs here. It should emit normalized task events, which Phase 8 already knows how to display and celebrate selectively.

## Phase Zeta — integrations/background/sync

Build on TaskService, MemoryService, provider routing, notification events, and Tauri background process support.

## Phase Eta — plugin SDK

Build on the Phase Alpha connector contract and Phase Delta permission model. Plugins must request provider capability through Desktop Buddy rather than reading keys.

## Phase 9 — production hardening

Requires the complete repository, especially:

- `package.json` and lock file;
- TypeScript/Vite configuration;
- `src-tauri` backend and Tauri configuration;
- `public/assets/character` and director files;
- voice-engine scripts and requirements;
- migration/validator scripts;
- installer/updater configuration.

## Known files not contained in the uploaded `src.zip`

The following cannot be reconstructed safely from frontend memory and must remain preserved in the user’s repository:

- `package.json`, package lock, `tsconfig*.json`, `vite.config.*`, `index.html`;
- complete `src-tauri/` tree and Cargo lock;
- complete `public/assets/` character, director, motion, expression, texture, and voice-pack files;
- `voice-engine/` Python scripts, requirements, models, and local environment configuration;
- project validation scripts and documentation outside `src`.

The updated source snapshot supplied with this hotfix preserves every file from the uploaded `src.zip`; it does not invent replacements for these non-`src` files.
