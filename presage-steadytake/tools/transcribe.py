"""Word-level transcript of a take, on your own machine (faster-whisper; nothing is uploaded).

    pip install faster-whisper numpy      # ffmpeg must be on PATH
    python tools/transcribe.py my-take.mp4 my-take.words.json [model]

Then: node steadytake.mjs analyze my-take.mp4 --transcript my-take.words.json
Each "Out of air" marker then names the line you ran out of air on.
"""
import json
import subprocess
import sys

import numpy as np
from faster_whisper import WhisperModel

src, dst = sys.argv[1], sys.argv[2]
model = sys.argv[3] if len(sys.argv) > 3 else "small"
pcm = subprocess.run(
    ["ffmpeg", "-nostdin", "-v", "error", "-i", src, "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
    capture_output=True, check=True,
).stdout
audio = np.frombuffer(pcm, np.int16).astype(np.float32) / 32768.0
segments, info = WhisperModel(model, device="cpu", compute_type="int8").transcribe(audio, word_timestamps=True)
words = [
    {"start": round(w.start, 2), "end": round(w.end, 2), "word": w.word.strip()}
    for s in segments
    for w in s.words
]
with open(dst, "w", encoding="utf-8") as f:
    json.dump({"language": info.language, "model": model, "words": words}, f, ensure_ascii=False)
print(f"{len(words)} words ({info.language}) -> {dst}")
