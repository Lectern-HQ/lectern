# 1. Whisper engine: whisper.cpp

Status: accepted for macOS, 2026-10-14. Windows to confirm (#28).

## Context

The command line pipeline uses mlx-whisper (Python, Apple GPU) with settings that stopped the repetition loops. The app has to bundle an engine, and it must also run on Windows. mlx-whisper runs only on Apple Silicon.

## What was measured

Lecture 311754 (1h45, English), model large-v3-turbo, MacBook Pro M1 Pro, 32 GB. Details in #74.

| | mlx-whisper 0.4.3 | whisper.cpp 1.9.5 (Metal, Silero VAD) |
|---|---|---|
| Transcription time | 337 s | 218 s |
| Repetition loops | none (longest run 2) | none (longest run 1) |
| Break | skipped by ffmpeg silence detection | no text, but 2 segments stretched over it |
| Names | "Mandel-Fleming", others missed | same |
| Timestamps | reference | median within 0.2 s |

## Packaging cost

| | mlx-whisper | whisper.cpp |
|---|---|---|
| What ships | a Python runtime and packages | one program and 6 libraries |
| Size | about 1.2 GB (`torch` alone is 582 MB, `mlx` 210 MB) plus Python | 7.4 MB of libraries plus an 0.8 MB program |
| Model | 1.5 GB, downloaded on first run | 1.5 GB, downloaded on first run |
| Signing and notarizing | every native library inside the Python packages | 7 files |
| Windows | not available | CPU, CUDA and Vulkan builds exist (to test in #28) |

## Decision

Use **whisper.cpp everywhere**, as a sidecar program, with:
- `--max-context 0` in place of `condition_on_previous_text=False`,
- Silero VAD (`--vad`) in place of ffmpeg silence detection,
- large-v3-turbo in ggml format, SHA-256 checked after download.

It is faster on the same Mac, shows no loop on the lecture that used to loop, gives the same text and timestamps, is about 150 times smaller to ship, and is the only option on Windows.

## Consequences

- The app's transcription step gets a small fix: a segment much longer than its words (the VAD gap) has its start moved to just before its speech, so subtitles do not appear during the break.
- whisper.cpp has no compression ratio or hallucination silence threshold. The loop warning in the pipeline stays, and is tested on more lectures during the beta.
- Misheard names need the planned glossary with either engine.
- `pipeline/transcribe_clips.py` and the mlx-whisper workaround for its `clip_timestamps` bug are retired when the app's transcription step lands. The upstream bug report (#23) is still useful for others.
- If #28 finds whisper.cpp unusable on Windows, this decision is reopened for Windows only.
