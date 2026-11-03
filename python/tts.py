"""The voice-over: Kokoro reads each line into a WAV, cached by voice, speed and text.

    python tts.py --serve CACHE_DIR

Reads one JSON object per line on stdin and answers each with one line of JSON:
  {"text", "voice", "speed"}      → {"file", "seconds"}
  {"text", "voice", "phonemes": true} → {"phonemes"}   (what Kokoro will say, to check a pronunciation)

A voice's first letter is its language (a: American English, b: British English, ...), as Kokoro names them.
Kokoro loads only when a line isn't in the cache yet.
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import warnings
from pathlib import Path

import numpy as np
import soundfile as sf

RATE = 24_000  # Kokoro's sample rate
REPO = "hexgrad/Kokoro-82M"


class Narrator:
    def __init__(self, cache: str) -> None:
        self.cache = Path(cache)
        self.cache.mkdir(parents=True, exist_ok=True)
        self.pipelines: dict[str, object] = {}

    def pipeline(self, voice: str):
        lang = voice[0]
        if lang not in self.pipelines:
            warnings.filterwarnings("ignore")
            from kokoro import KPipeline

            self.pipelines[lang] = KPipeline(lang_code=lang, repo_id=REPO)
        return self.pipelines[lang]

    def line(self, text: str, voice: str, speed: float) -> dict:
        digest = hashlib.sha1(f"{voice}|{float(speed)}|{text}".encode()).hexdigest()[:16]
        wav = self.cache / f"{digest}.wav"
        if not wav.exists():
            parts = [audio.numpy() for _, _, audio in self.pipeline(voice)(text, voice=voice, speed=float(speed))]
            sf.write(wav, np.concatenate(parts), RATE)
        return {"file": str(wav.resolve()), "seconds": round(sf.info(str(wav)).duration, 3)}

    def phonemes(self, text: str, voice: str) -> dict:
        out = self.pipeline(voice).g2p(text)  # English gives (phonemes, tokens)
        return {"phonemes": out[0] if isinstance(out, tuple) else out}


def main() -> None:
    if len(sys.argv) != 3 or sys.argv[1] != "--serve":
        sys.exit(__doc__)
    # Answers go to the real stdout; anything else written there (spaCy installing its model on first use, and
    # what it runs) goes to stderr, so it can't be taken for an answer.
    answers = os.fdopen(os.dup(1), "w", buffering=1)
    os.dup2(2, 1)
    sys.stdout = sys.stderr
    narrator = Narrator(sys.argv[2])
    for request in sys.stdin:
        if not request.strip():
            continue
        r = json.loads(request)
        out = narrator.phonemes(r["text"], r["voice"]) if r.get("phonemes") else \
            narrator.line(r["text"], r["voice"], r.get("speed", 1.0))
        print(json.dumps(out), file=answers, flush=True)


if __name__ == "__main__":
    main()
