# Desktop Buddy — Phase 8 Complete

Phase 8 joins five systems that were previously only foundations:

1. real routed AI conversation;
2. editable personality;
3. validated expressive character reactions and voice prosody;
4. intelligent layered memory;
5. persistent task monitoring.

## Conversation routing

Exact short presets and exact local utilities remain local. Compound messages use `HybridConversationResolver`, which supplies verified local evidence to the provider so one answer can cover both parts.

Examples:

- `I love you` → exact local preset.
- `I love you, but explain this error` → local social cue + AI answer in one reply.
- `What time is it?` → local clock.
- `What time is it, and explain time zones?` → verified local time + AI explanation.

## Editable files

Factory personalities:

- `src/config/personalities/female.default.json`
- `src/config/personalities/male.default.json`

Local fallback replies and continuous-mode greetings:

- `src/config/ConversationPresets.ts`

Local clock/date/time-zone utility responses:

- `src/ai/agents/LocalUtilityResponder.ts`

Editing a factory source file requires rebuilding. Runtime personality edits in Settings are stored as an application-data override and can be reset to the factory source.

## Expressive conversation

The provider returns a validated envelope containing reply text, reaction, memory proposals and optional task intent. The provider cannot send arbitrary Live2D parameters.

Approved conversational moods include neutral, happy, amused, loving, curious, confused, annoyed, angry, disgusted, sarcastic, condescending, sad, scared, surprised, embarrassed, proud, sleepy and focused.

`CharacterReactionPolicy` maps the validated mood to an approved high-level model state, applies intensity limits, and enforces repetition cooldowns. Typing retains visual priority, so a reaction waits until typing ends rather than replacing the keyboard animation.

Voice modulation is generated locally from the same reaction. Angry/scared delivery becomes somewhat faster and higher; sad/sleepy delivery becomes slower and lower; sarcastic/condescending delivery becomes slower and slightly lower. Values are clamped so a provider cannot create extreme pitch or speed.

Edge TTS exposes rate and pitch rather than a full emotion-style API, so this is controlled prosody, not studio-quality emotional acting. More expressive timbre can later use a compatible local/custom synthesis engine.

## Direct expression commands

Commands such as these work without spending an AI request:

- `Show an angry expression.`
- `Smile.`
- `Look sarcastic.`
- `Be condescending.`
- `Return to a neutral expression.`

The response wording, voice modulation and approved model state use the same mood.

## Celebration policy

Ordinary conversational AI responses never use the task-completion celebration/jump.

A task celebrates only when all of these are true:

- it is not a conversation request;
- it completes successfully;
- its metadata explicitly contains `celebrateOnComplete: true`.

Provider conversation tasks use:

- `conversationTask: true`
- `celebrateOnComplete: false`

This leaves the celebration signal for real monitored work. Actual observation of external ChatGPT, Claude or another application requires the later screen/application connector and permission phases. Phase 8 supplies the persistent task/event contract those watchers will emit into.

## Intelligent memory layers

Phase 8 keeps separate layers:

- timestamped episodic conversation turns;
- reusable stable question/answer records;
- structured facts;
- named entity profiles;
- ordered collections;
- decisions and corrections;
- uncertain Review candidates;
- completed task summaries.

The AI may propose structured records but cannot write arbitrary database content. Local policy checks sensitivity, confidence, importance, classification completeness, duplicate slots and canonical collections.

Example:

`I would like to watch Naruto.`

can become:

- type: collection item
- subject: User
- predicate: wants to watch
- object: Naruto
- collection: Anime

`I would love to watch Bleach.` is stored in the same Anime collection, not merged into a session-summary blob.

Uncertain classifications go to Review. The Memory panel supports editing the text, changing subject/category/predicate/object/collection, pinning and marking outdated. Outdated records remain in history but are excluded from ordinary AI retrieval. Content and classification corrections maintain history metadata.

## Task monitoring

The persistent Task Monitor supports:

- created, queued, running, waiting-for-user, paused, completed, failed, cancelled and interrupted states;
- validated transitions;
- progress and current step;
- parent/subtask display;
- approval/rejection;
- pause/resume/cancel/retry;
- event history;
- result summaries and result-file metadata;
- classified failure categories;
- restart recovery;
- memory extraction from completed non-conversation tasks.

The success simulation opts into celebration. Ordinary provider replies do not.

## Security boundaries

Phase 8 does not grant arbitrary model parameters, shell access, file access, screen access, browser control or unrestricted memory access. Those capabilities remain behind later connector, permission, sandbox and computer-control phases.
