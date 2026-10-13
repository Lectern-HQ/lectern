"""Lectern pipeline, command line version.

Lecture link (or local file) in, transcript out:
  1. read the session for the lecture's site from the browser (spikes/cookie-reader)
  2. download with yt-dlp, then delete the cookie file
  3. extract 16 kHz mono audio with ffmpeg
  4. transcribe with mlx-whisper, using the settings that fixed the loops
  5. write .txt .srt .vtt .tsv .json, report loop warnings, delete the media

Usage:
  .venv/bin/python pipeline/lectern.py <lecture url or file> [--language en] [--out DIR] [--keep-media]
"""

import argparse
import collections
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COOKIE_READER = ROOT / "spikes/cookie-reader/target/debug/cookie-reader"
VENV_BIN = ROOT / ".venv/bin"
WORK_DIR = Path.home() / "Library/Caches/Lectern/work"
TRANSCRIBE_CLIPS = ROOT / "pipeline/transcribe_clips.py"
LANGUAGES = {"en", "fr", "de", "it"}


def run(cmd, **kwargs):
    print("+", " ".join(str(c) for c in cmd[:3]), "...", flush=True)
    return subprocess.run(cmd, check=True, **kwargs)


def empty_work_dir():
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    os.chmod(WORK_DIR, 0o700)
    for entry in WORK_DIR.iterdir():
        if entry.is_dir():
            shutil.rmtree(entry)
        else:
            entry.unlink()


def safe_name(text):
    # No dots: the output writer treats everything after a dot as the file extension.
    text = re.sub(r"[^\w\s(),-]", "", text, flags=re.UNICODE)
    return re.sub(r"\s+", " ", text).strip()[:120] or "lecture"


def download(url):
    """Returns (media path, title). The cookie file exists only during the download."""
    jar = WORK_DIR / "cookies.txt"
    try:
        run([COOKIE_READER, "export", url, WORK_DIR])
        result = run(
            [
                "yt-dlp", "--cookies", jar, "--no-simulate", "--no-progress",
                "--print", "%(title)s [%(id)s]",
                "-o", str(WORK_DIR / "media.%(ext)s"), url,
            ],
            capture_output=True, text=True,
        )
    finally:
        jar.unlink(missing_ok=True)
    title = result.stdout.strip().splitlines()[-1] if result.stdout.strip() else "lecture"
    media = next(WORK_DIR.glob("media.*"))
    return media, title


def extract_audio(media):
    wav = WORK_DIR / "audio.wav"
    run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
         "-i", media, "-vn", "-ac", "1", "-ar", "16000", wav])
    return wav


# Silence longer than this is skipped (the break, dead air before the start).
# Shorter pauses are left to Whisper's own silence handling.
SILENCE_DB = -45
SILENCE_MIN_SECONDS = 30
SILENCE_PADDING_SECONDS = 1.0


def speech_clips(wav):
    """Return [[start, end], ...] of the parts that are not long silences (end None = to the end).

    Times stay on the original timeline, so no offset arithmetic is needed afterwards.
    """
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", wav,
         "-af", f"silencedetect=noise={SILENCE_DB}dB:d={SILENCE_MIN_SECONDS}",
         "-f", "null", "-"],
        capture_output=True, text=True, check=True,
    )
    starts = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", result.stderr)]
    ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", result.stderr)]
    silences = list(zip(starts, ends + [None] * (len(starts) - len(ends))))

    clips, cursor = [], 0.0
    for start, end in silences:
        clip_end = start + SILENCE_PADDING_SECONDS
        if clip_end - cursor >= 2:  # ignore slivers, e.g. silence right at the start
            clips.append((cursor, clip_end))
        if end is None:  # silence runs to the end of the file
            cursor = None
            break
        cursor = max(0.0, end - SILENCE_PADDING_SECONDS)
    if cursor is not None and duration_seconds(wav) - cursor >= 2:
        clips.append((cursor, None))  # last clip runs to the end of the file

    for start, end in silences:
        length = (end - start) if end else 0
        print(f"  skipping silence {fmt_time(start)} to {fmt_time(end) if end else 'end'} ({length:.0f} s)")
    return [[round(start, 1), None if end is None else round(end, 1)] for start, end in clips]


def duration_seconds(path):
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
        capture_output=True, text=True, check=True,
    )
    return float(result.stdout.strip())


def fmt_time(seconds):
    s = int(seconds)
    return f"{s // 3600}:{s // 60 % 60:02d}:{s % 60:02d}"


def transcribe(wav, language, out_dir, name):
    clips = speech_clips(wav)
    # caffeinate -i keeps the Mac awake for as long as the transcription runs.
    run(["caffeinate", "-i", VENV_BIN / "python", TRANSCRIBE_CLIPS,
         wav, json.dumps(clips), language, out_dir, name])


def transcript_lines(text):
    return [line.strip() for line in text.splitlines() if line.strip()]


def longest_identical_run(lines):
    """Length of the longest run of one line repeated back to back (the loop symptom)."""
    longest, current, previous = 0, 0, None
    for line in lines:
        current = current + 1 if line == previous else 1
        longest = max(longest, current)
        previous = line
    return longest


def repeated_short_lines(lines, min_count=5, max_length=20):
    """Short lines that appear at least min_count times, most frequent first."""
    counts = collections.Counter(line for line in lines if len(line) <= max_length)
    return [(text, n) for text, n in counts.most_common() if n >= min_count]


def loop_report(txt_path):
    """Warn about the failure modes the user hit: repeated short lines."""
    lines = transcript_lines(txt_path.read_text())
    longest_run = longest_identical_run(lines)
    print(f"\nlines: {len(lines)}  longest run of one identical line: {longest_run}")
    for text, n in repeated_short_lines(lines)[:5]:
        print(f"  short line repeated {n} times: {text!r}")
    if longest_run >= 10:
        print("WARNING: possible repetition loop, check the transcript")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("source", help="lecture link (https) or local audio/video file")
    parser.add_argument("--language", default="en", choices=sorted(LANGUAGES))
    parser.add_argument("--out", default=str(Path.home() / "Documents/Lectern Transcripts"))
    parser.add_argument("--keep-media", action="store_true")
    args = parser.parse_args()

    out_dir = Path(args.out).expanduser()
    out_dir.mkdir(parents=True, exist_ok=True)
    empty_work_dir()
    started = time.monotonic()
    try:
        if args.source.startswith("https://"):
            media, title = download(args.source)
        elif os.path.isfile(args.source):
            media, title = Path(args.source), Path(args.source).stem
        else:
            sys.exit("source must be an https link or an existing file")
        print(f"title: {title}  ({time.monotonic() - started:.0f} s)")

        wav = extract_audio(media)
        print(f"audio ready ({time.monotonic() - started:.0f} s)")

        name = safe_name(title)
        transcribe(wav, args.language, out_dir, name)
        print(f"transcribed ({time.monotonic() - started:.0f} s)")

        loop_report(out_dir / f"{name}.txt")
        print(f"\noutput: {out_dir / name}.(txt|srt|vtt|tsv|json)")
    finally:
        if args.keep_media:
            for m in WORK_DIR.glob("media.*"):
                shutil.move(m, out_dir / m.name)
        empty_work_dir()


if __name__ == "__main__":
    main()
