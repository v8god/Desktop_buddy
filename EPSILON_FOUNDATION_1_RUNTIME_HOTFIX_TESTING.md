# Epsilon Foundation 1 Runtime Hotfix — Testing

This hotfix corrects three issues without removing existing functionality:

1. The eighth Companion radial item is laid out beside the existing items instead of overlapping them.
2. Local Companion reactions use visible, finite animation states or the existing event-specific animation channels.
3. Comment reactions use the selected Desktop Buddy voice, but only when the conversation controller is idle.

## Validation

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
node scripts\validate-epsilon-foundation-1-runtime-hotfix.mjs
node scripts\validate-phase-epsilon-1.mjs
node scripts\validate-phase-epsilon-regression.mjs
npm run build
cargo check --manifest-path src-tauri\Cargo.toml
```

## Run

```bat
npm run tauri dev
```

## Manual checks

- Open the radial menu. Companion must no longer overlap Private mode or Talk.
- Test laptop unplugged: a visible curious movement should occur.
- Test Wi-Fi disconnected: a visible surprised movement should occur.
- Test typing long: a finite soft-smile movement should occur.
- Test notification received: the established notification pop should occur without speech.
- Test ambient animation several times: each press should choose a visible finite idle reaction.
- With voice enabled and the controller idle, test laptop unplugged or Wi-Fi disconnected. The toast should appear and the selected voice should speak it.
- While Desktop Buddy is already speaking, trigger a Companion comment. It must wait until the current response finishes.
- Start speaking or press push-to-talk while a Companion comment begins. The user interaction must interrupt/take priority.
- During a continuous voice conversation, Companion comments must not insert themselves into the session.
- With voice muted, comments remain visible as text and animation but do not speak.
