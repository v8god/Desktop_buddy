# Pre-generated custom voice pack

Place exported WAV, MP3, OGG, or M4A clips in this folder and map each response ID in `manifest.json`.

Example:

```json
{
  "id": "my-voice",
  "name": "My voice",
  "language": "en-IN",
  "clips": {
    "hello": "hello.wav",
    "thanks": "thanks.mp3",
    "identity": "identity.wav"
  }
}
```

Supported fixed-response IDs are listed in `docs/VOICE_PACK_GUIDE.md`.
Dynamic replies such as the live time, date, and future AI-generated text cannot be represented by a finite clip pack; Desktop Buddy uses gTTS as the fallback for those lines.
