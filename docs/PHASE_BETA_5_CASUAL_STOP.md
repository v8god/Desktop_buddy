# Phase Beta.5 — Casual-stop reliability

## Problem

The Talk setting allowed casual-stop commands, but phrases such as `goodbye`, `shutdown`, and `shut up` could still pass into the provider and continuous mode could rearm after the answer.

## Fix

`VoiceConversationController` now performs deterministic stop detection before calling the conversation agent. A matching standalone phrase immediately:

1. clears `continuousRequested`;
2. clears the continuous greeting state;
3. cancels the current silence timer;
4. marks the session inactive after the local response;
5. prevents `finishResponseCycle` from reopening the microphone.

The memory-aware preset layer still supplies the localized spoken response. The stop itself no longer depends on an AI obeying a prompt.

## Phrase classification

The detector accepts short standalone commands and harmless fillers such as `okay`, `please`, and `now`.

Examples that stop casual mode:

- `Okay, goodbye for now.`
- `Bye-bye.`
- `Please shut up now.`
- `Shutdown.`
- `Go to sleep.`
- `फिर मिलेंगे`
- `चुप हो जाओ`
- `hasta luego`
- `перестань слушать`

Examples that do not use the casual-stop path:

- `Shut down my computer.`
- `Please power off the laptop.`
- `Why did the server shut down?`
- `Tell me how shutdown works.`

Computer-control wording remains a future tool request and performs no OS action in this phase.

## Live-setting correction

The controller now accepts updated runtime options while a voice session is active. Turning “Voice commands can end casual talk” on or off in the Talk panel takes effect immediately.
