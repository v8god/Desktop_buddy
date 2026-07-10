# Phase Beta.1 — Conversation, Memory and Voice Corrections

Phase Beta.1 is a corrective iteration on the secure provider layer. It does not begin Phase 8 personality or character-emotion work.

## Local runtime awareness

Desktop Buddy answers current time, date and time-zone questions from the computer clock before contacting an AI provider. The routed provider also receives the exact runtime date, time, time zone and browser online/offline indicator in its system context.

This is not a general web-browsing tool. Live news, weather, prices and web search still require an explicit search/browser capability in a later agent/tool phase or a provider model that independently offers grounded search.

## Preset-first routing

Short standalone phrases can use local presets without spending provider tokens. Examples include `I love you`, `thank you`, `goodbye`, `go to sleep` and `shut up`.

Matching is exact after light punctuation normalization. A mixed or longer request such as `I love you, but help me debug this` is not swallowed by the preset and is sent to the routed AI.

Explicit computer-control wording such as `shut down the computer` or `shut the computer down` does not stop Windows. It receives a safe local response because computer control is not implemented yet.

## Casual stop commands

When **Voice commands can end casual talk** is enabled, standalone phrases such as goodbye, go to sleep, shut up and shut down end continuous casual listening. They do not close Desktop Buddy or shut down Windows.

Turning the toggle off keeps continuous conversation running after those phrases.

## Asterisk and speech cleanup

Assistant Markdown emphasis and star characters are removed before display and before TTS, so the voice does not read “asterisk.” The provider prompt also asks models not to censor ordinary profanity with stars.

Typed user input is preserved exactly, except secret-like values are still excluded from memory. Browser/WebView speech recognition may censor a spoken word before Desktop Buddy receives the transcript. In that case the missing token is shown as `[censored word]` and a notice explains that exact recovery was impossible. An uncensored local recognizer such as a future Whisper adapter is required to solve that upstream limitation fully.

## Episodic memory

Almost every safe user and assistant turn is stored as timestamped episodic memory. Each turn receives an importance score and one of these labels:

- low;
- medium;
- high;
- critical.

Episodic turns are evidence about what happened at a particular time; they are not automatically permanent facts. Durable facts, collections and person profiles remain separate.

Time-scoped questions such as `What did I prefer yesterday?` retrieve turns from the requested local date window. Preference/activity aliases help connect wording such as `prefer` with earlier statements such as `I would like pancakes`.

## Relevance protection

The old forced sentence `I remember something related...` has been removed. Ordinary replies receive no memory context when retrieval has no strong topical, entity or temporal match. Retrieved entries are marked as supporting evidence, and the provider is instructed to ignore anything that does not directly help with the current request.

## Stable answer reuse

An exact repeated question may reuse its nearest earlier assistant answer locally when the question is considered stable. Current or changing topics such as time, date, weather, news, prices, versions, availability and schedules are never answered from this cache.

Similar but non-identical questions still go to the AI with relevant prior conversation as evidence.

## User correction

Memory cards have an **Edit** control. Correcting a memory stores the new text, refreshes its search vector and keeps the previous content in correction metadata.

## Edge TTS

Phase Beta.1 adds an online Microsoft Edge neural voice source through the Python `edge-tts` package. The approved starter catalogue includes female and male Indian, US and UK English voices. Text is cleaned and punctuated before synthesis, and the existing speed and pitch settings are mapped to Edge TTS rate and pitch controls.

Edge TTS requires internet access and the package installed inside `voice-engine/.venv`. It is not an offline voice engine. Piper remains the offline lightweight option.
