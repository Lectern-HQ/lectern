"""Read the transcripts of both engines into one shape: a list of (start s, end s, text)."""

import json


def from_mlx(data):
    """mlx-whisper writer JSON: {"segments": [{"start": s, "end": s, "text": ...}]}."""
    return [(s["start"], s["end"], s["text"].strip()) for s in data["segments"]]


def from_whisper_cpp(data):
    """whisper.cpp `-oj` JSON: {"transcription": [{"offsets": {"from": ms, "to": ms}, "text": ...}]}."""
    return [
        (s["offsets"]["from"] / 1000, s["offsets"]["to"] / 1000, s["text"].strip())
        for s in data["transcription"]
    ]


def load(path, engine):
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    return {"mlx": from_mlx, "whisper.cpp": from_whisper_cpp}[engine](data)
