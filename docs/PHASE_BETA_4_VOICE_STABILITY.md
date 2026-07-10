# Phase Beta.4 — Recognition and Playback Stability

## Recognition isolation

Continuous conversation is a chain of short microphone attempts. Beta.3 identified the whole chain only by one operation number, so late browser events from attempt 1 could affect attempt 2.

Beta.4 adds an independent turn number:

```text
continuous operation 42
├── recognition turn 101
├── recognition turn 102
└── recognition turn 103
```

Every transcript callback, microphone-level callback, silence timer, and recognition result carries both identifiers. A callback is accepted only when both still match.

A valid transcript immediately resets the no-speech counter. An empty result increments it once for that turn only.

## Playback cancellation model

User controls are commands, not failures:

```text
Stop / Mute
    ↓
invalidate playback run
    ↓
settle pending audio wait without error
    ↓
ignore late synthesis result
    ↓
never activate provider fallback
```

Edge synthesis cannot cancel the Rust/Python command already in progress, but its late result is discarded before audio starts.

## Pause while synthesis is pending

If Pause is pressed before Edge has returned audio, the run enters a paused-before-play state. When audio arrives it remains stopped. Resume starts that same clip.

## Talk layout

The Talk view now uses the same constrained scroll body as Settings. Playback controls are rendered before the response and are sticky at the top of the scroll viewport.
