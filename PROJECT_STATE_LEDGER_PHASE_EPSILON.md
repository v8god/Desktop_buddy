# Project State Ledger — Phase Epsilon

## Current state after Foundation 1
Status: **Epsilon started; Foundation 1 implementation provided for local testing.**

### Implemented source boundaries
- `src/epsilon/models`
- `src/epsilon/config`
- `src/epsilon/services`
- `src/ui/components/CompanionPanel.tsx`
- `src-tauri/src/epsilon.rs`

### Integration points
- Existing radial menu receives one additive `companion` action.
- Existing quick panel renders the new Companion panel.
- Existing overlay feeds exact idle duration and typing state into the Companion engine.
- Existing task completion events can produce local compile/build-complete context.
- Existing animation scheduler receives supported state IDs only.
- Existing preference store remains untouched; Companion preferences use a separate versioned key.

### Privacy properties
- Default privacy mode stores application name only.
- Window titles require both an explicit window-title toggle and the `window-titles` privacy mode.
- Pause mode clears active application/window context.
- Keyboard monitoring receives only an activity boolean from the existing detector; it does not receive typed characters.
- Native collection is read-only.

### Not yet complete
See `PROJECT_PHASE_ROADMAP_PHASE_EPSILON.md` for deferred Epsilon increments.
