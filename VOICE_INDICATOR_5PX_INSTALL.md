# Desktop Buddy — 5 px Voice Indicator Hotfix

This small patch changes only the voice/listening/thinking indicator placement.

## What changes

- Restores the original indicator scale range and visual animation.
- Keeps the indicator outside the model bounds.
- Sets the visible gap above the rendered head/model to 5 px.
- Reduces reserved top headroom from 52 px to 42 px.

## Install

Extract into:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

Then run:

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
node .\scripts\validate-personality-voice-ui.mjs
npm run build
npm run tauri dev
```

## Authoritative files

- `src/characters/live2d/Live2DPropLayer.ts`
  - `VOICE_INDICATOR_GAP = 5`
  - `paintVoiceIndicator()` controls the old dot/bar look.
  - `animateVoiceIndicator()` controls the old pulse/bar motion.
  - `layoutVoiceIndicator()` controls scale and position above the head.
- `src/ui/pages/DesktopBuddyOverlay.tsx`
  - `topHeadroom: 42` controls reserved transparent space.
- `src/characters/live2d/Live2DCharacterRuntime.ts`
  - `recalculateViewportLayout()` applies the headroom to model fitting.
- `src/characters/types/CharacterManifest.ts`
  - declares the optional `topHeadroom` mount property.
