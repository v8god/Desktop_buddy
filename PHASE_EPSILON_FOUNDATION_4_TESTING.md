# Epsilon Foundation 4 Testing

## Commands

```bat
node scripts\validate-phase-epsilon-4.mjs
node scripts\validate-phase-epsilon-4-regression.mjs
npm run build
cargo check --manifest-path src-tauri\Cargo.toml
npm run tauri dev
```

## Notepad accessibility test

1. Enable Companion Mode and Screen awareness.
2. Keep Active-window understanding on demand.
3. Enable Read accessible window text.
4. Type a harmless sentence in Notepad.
5. Click Read active window now while Notepad is the foreground window.
6. Accessible text should be greater than zero and the local summary should update.

## Screen AI diagnostic test

1. Enable AI screen analysis.
2. Click Read active window now.
3. Check Screen AI status and Screen AI input.
4. Without a configured route, status should say unavailable and show a reason.
5. With a text route, status should complete using text.
6. With an enabled vision route and image sharing permission, input should be vision.

## Spontaneous conversation test

1. Enable Companion Mode and Spontaneous comments.
2. Click Speak a spontaneous line now.
3. A visible reaction and spoken line should occur.
4. Enable Use AI for spontaneous comments only after a text provider is configured.
5. During normal Talk speech, trigger the manual spontaneous line; it must wait rather than interrupt.
6. Automatic comments obey silent hours, active typing, comment limits and conversation-frequency cooldowns.
