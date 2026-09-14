# Phase Epsilon Foundation 3 Testing

## Automated validation

From the project root in Command Prompt:

```bat
node scripts\validate-phase-epsilon-3.mjs
node scripts\validate-phase-epsilon-3-regression.mjs
node scripts\validate-phase-epsilon-2.mjs
node scripts\validate-phase-epsilon-2-regression.mjs
npm run build
cargo check --manifest-path src-tauri\Cargo.toml
```

Launch afterward:

```bat
npm run tauri dev
```

## Test A — model-aware role list

1. Open Companion.
2. Set Role options to Follow active model.
3. Select a feminine model/voice and confirm the catalog includes Girlfriend-style and Sister, but not Boyfriend-style, Brother or Butler.
4. Select a masculine model/voice and confirm the catalog includes Boyfriend-style, Brother and Butler, but not Girlfriend-style or Sister.
5. Test the manual Feminine and Masculine catalog overrides.
6. Restart Desktop Buddy and verify the selection persists.

Expected: role changes do not remove the existing personality controls, voice choice, memory, tasks or other radial options.

## Test B — safe role delivery

Test local Companion events under Standard, Secretary, Friend and Sister/Brother roles.

Expected: wording style changes lightly. Romantic-style presets remain ordinary, non-sexual and non-possessive. No preset should claim to be the user's only relationship or use controlling jealousy.

## Test C — on-demand local understanding

Use these settings:

```text
Enable Companion Mode: On
Screen awareness: On
Active-window understanding: On demand
Read accessible visible text locally: On
AI screen analysis: Off
Share active-window image with AI: Off
```

Open VS Code, Command Prompt, a browser or a document. Return to Companion and press **Read active window now**.

Expected:

- status changes from Reading to Ready;
- the active application is shown;
- a local summary appears;
- accessible character count may be greater than zero when Windows exposes controls;
- no image is sent to AI;
- no screenshot file is created.

## Test D — sensitive blocking

1. Put `notepad.exe` temporarily into the blocked-app list.
2. Open Notepad and press Read active window now.
3. Remove it afterward.
4. Open a window whose title visibly contains login, password, checkout, banking or incognito/private browsing wording.

Expected: status becomes Blocked and no AI analysis occurs.

Also test a password manager when available. Common password managers are blocked by default.

## Test E — automatic modes

Set Sample interval to 30 seconds.

- In Sampled mode, remain on a non-sensitive application and stop typing. A local reading should occur at approximately the configured interval.
- In Active mode, readings occur more frequently but never faster than the built-in 15-second floor.
- While keyboard activity is detected, automatic low-priority screen readings should wait.
- In Private/pause mode or Sleep mode, automatic reading stops.

## Test F — text-only AI screen analysis

Configure a working text AI provider. Keep image sharing off.

```text
AI screen analysis: On
Share active-window image with AI: Off
Max screen AI analyses/hour: 1
```

Press Read active window now.

Expected: only privacy-filtered application context, local summary and available accessibility text are sent. The hourly counter increases at most once. Ordinary Talk/user speech remains higher priority than a proactive comment.

## Test G — optional vision analysis

Use only a provider/model known to accept image input.

1. In AI Providers, enable Vision/image input for that provider.
2. Enable AI screen analysis.
3. Enable Share active-window image with AI.
4. Open a harmless test window containing a simple image or diagram.
5. Press Read active window now.

Expected:

- the current foreground window is captured, scaled and held in memory;
- the UI indicates whether an image was shared;
- a provider without the Vision capability is not selected for an image request;
- private, sleep and blocked-app rules still prevent capture.

Turn image sharing off after the test when it is not needed.

## Test H — foreground race protection

Press Read active window now and immediately switch to another application several times.

Expected: Desktop Buddy either reads the verified current app or reports that the foreground application changed. It should not label one application's content as another application's content.

## Test I — regression

Confirm:

- radial menu spacing is still correct;
- Talk and mute still work;
- requested speech has priority over Companion speech;
- cursor tracking works;
- typing reaction works;
- dragging/throwing works;
- Memory, Tasks, Personality, Security, Settings and AI Activity open;
- tray-only overlay behavior remains;
- Foundation 1 and Foundation 2 validators continue to pass.
