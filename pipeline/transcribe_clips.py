"""Transcribe only the given parts of an audio file with mlx-whisper, keeping the original timeline.

mlx-whisper 0.4.3 accepts several clips in `clip_timestamps`, but never jumps to the start of
the second clip: after the first clip it keeps going through the gap (the break). So each
clip is transcribed in its own call. One clip per call is handled correctly, and its
timestamps are already on the original timeline.

Usage: python transcribe_clips.py <wav> <clips json> <language> <out dir> <name>
  clips json: [[start, end], ..., [start, null]] in seconds; null means "to the end".
"""

import json
import sys

import mlx_whisper
from mlx_whisper.writers import get_writer

MODEL = "mlx-community/whisper-large-v3-turbo"

# The user's proven settings (see CLAUDE.md, "Proven manual recipe").
SETTINGS = dict(
    condition_on_previous_text=False,
    word_timestamps=True,
    hallucination_silence_threshold=2.0,
    compression_ratio_threshold=2.0,
)

WRITER_OPTIONS = {"highlight_words": False, "max_line_width": None,
                  "max_line_count": None, "max_words_per_line": None}


def main():
    wav, clips_json, language, out_dir, name = sys.argv[1:6]
    clips = json.loads(clips_json)

    segments = []
    for number, (start, end) in enumerate(clips, 1):
        print(f"clip {number}/{len(clips)}: {start:.0f} s to {'end' if end is None else f'{end:.0f} s'}",
              flush=True)
        result = mlx_whisper.transcribe(
            wav,
            path_or_hf_repo=MODEL,
            language=language,
            clip_timestamps=[start] if end is None else [start, end],
            verbose=False,
            **SETTINGS,
        )
        segments.extend(result["segments"])

    for i, segment in enumerate(segments):
        segment["id"] = i
    merged = {
        "text": "".join(s["text"] for s in segments),
        "segments": segments,
        "language": language,
    }
    get_writer("all", out_dir)(merged, name, WRITER_OPTIONS)


if __name__ == "__main__":
    main()
