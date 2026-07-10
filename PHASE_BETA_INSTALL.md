# Desktop Buddy Phase Beta — Install and Review

## Before applying

This is a cumulative patch. Apply it over the current project root. Do not paste API keys into source files, `.env` files committed to Git, screenshots, chat messages or bug reports.

Expected project root from the latest build output:

```text
E:\claude_tomb_Buddy\desktop-buddy
```

## Install

1. Close `npm run tauri dev` and any running Desktop Buddy process.
2. Back up the current project or commit the current Git state.
3. Extract the patch so that `src`, `src-tauri`, `docs` and `scripts` merge into the project root.
4. Open Command Prompt in the project root.

```bat
cd /d E:\claude_tomb_Buddy\desktop-buddy
```

Confirm the important files exist:

```bat
dir .\src-tauri\src\ai_provider.rs
dir .\src\ai\services\AIProviderService.ts
dir .\src\ui\components\AIProviderPanel.tsx
dir .\scripts\validate-phase-beta.mjs
```

Run the static patch validator:

```bat
node .\scripts\validate-phase-beta.mjs
```

Build the frontend:

```bat
npm run build
```

Compile the Rust backend and download the new Rust dependencies if necessary:

```bat
cargo check --manifest-path .\src-tauri\Cargo.toml
```

Run the Phase Beta Rust unit tests:

```bat
cargo test --manifest-path .\src-tauri\Cargo.toml ai_provider
```

Start Desktop Buddy:

```bat
npm run tauri dev
```

Run each command separately. Stop at the first failure and preserve output beginning at the first error line.

## Interface test

1. Open the radial menu.
2. Open **Settings**.
3. Scroll to **AI Providers**.
4. Expand the provider you want.
5. Verify/edit its model ID.
6. Enter a label such as `Primary`.
7. Paste the key and press **Store key**.
8. Press **Test** on that key.
9. Use **Routing test** with `Automatic route and failover`.
10. Open Talk and submit a typed message. The agent label should now describe the secure routed AI layer.

## Multi-key failover test

A safe deterministic test is:

1. Add a deliberately invalid key as priority 1.
2. Add a valid key as priority 2.
3. Send a Routing test.
4. The first key should become `invalid`.
5. The second key should complete the request and become active.
6. Delete the deliberately invalid key afterward.

You can also disable a primary key to verify that the next enabled key is selected without sending an invalid credential. OpenRouter limit/remaining-credit information is refreshed automatically with a short cache and can also be refreshed by pressing **Test**.

## Final-key warning test

Keep only one enabled usable credential and send a Routing test. The result should include a warning that Desktop Buddy is using its final currently usable key.

## Custom Kaggle/ngrok endpoint test

Choose **Add Kaggle, ngrok, local, or custom endpoint**.

For an OpenAI-compatible server use:

```text
Protocol: OpenAI-compatible JSON
Base URL: https://your-current-ngrok-domain
Chat path: /v1/chat/completions
Health path: /health
Model: the model identifier expected by your server
```

For a simple server that accepts a prompt/messages JSON object and returns `response`, `text`, `answer`, `output`, `output_text`, or `message.content`, choose **Simple JSON**.

If the endpoint has no token, uncheck **Endpoint requires a token**. A public ngrok inference endpoint should normally have authentication to prevent strangers from consuming the Kaggle session.

## Security review

After storing a key:

- the UI must show only a masked suffix;
- reopening Settings must not reveal the key;
- `ai-provider-registry.json` must not contain the full key;
- source files must not contain the key;
- project-state exports must not contain the key;
- deleting the credential must remove it from the OS vault.

On Windows, the native secret is stored through Windows Credential Manager. The metadata path is shown in the AI Providers panel.

## Review checkpoints before Phase 8

Phase Beta is accepted only when:

- `npm run build` passes;
- `cargo check` passes;
- Rust unit tests pass;
- a supported provider key can be saved, tested and used;
- two-key failover works;
- disabling/removing/replacing a key works;
- the final-key warning appears;
- a custom endpoint can be configured;
- no saved key is visible in React state after storage, metadata JSON, logs or project exports;
- ordinary Talk responses use the routed provider when configured and local fallback when none is configured.
