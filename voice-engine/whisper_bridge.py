"""One-shot local multilingual transcription bridge for Desktop Buddy.

The Tauri backend writes a temporary microphone recording and invokes this
script using voice-engine/.venv. Audio stays on the user's computer. The first
run may download the selected faster-whisper model into the normal model cache.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--audio", required=True)
    parser.add_argument("--model", choices=("tiny", "base", "small"), default="base")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    audio_path = Path(args.audio)
    if not audio_path.is_file():
        print("The microphone recording file does not exist.", file=sys.stderr)
        return 2

    try:
        from faster_whisper import WhisperModel
    except Exception as exc:  # The Rust wrapper converts this to an install hint.
        print(f"faster_whisper is unavailable: {exc}", file=sys.stderr)
        return 3

    device = os.environ.get("DESKTOP_BUDDY_WHISPER_DEVICE", "cpu").strip() or "cpu"
    compute_type = os.environ.get(
        "DESKTOP_BUDDY_WHISPER_COMPUTE_TYPE",
        "int8" if device == "cpu" else "default",
    ).strip()

    try:
        model = WhisperModel(args.model, device=device, compute_type=compute_type)
        segments, info = model.transcribe(
            str(audio_path),
            beam_size=5,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 350},
            condition_on_previous_text=False,
        )
        text = " ".join(segment.text.strip() for segment in segments if segment.text.strip()).strip()
        payload = {
            "text": text,
            "language": getattr(info, "language", "und") or "und",
            "languageProbability": float(getattr(info, "language_probability", 0.0) or 0.0),
            "model": args.model,
        }
        print(json.dumps(payload, ensure_ascii=False))
        return 0
    except Exception as exc:
        print(f"Local multilingual transcription failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 4


if __name__ == "__main__":
    raise SystemExit(main())
