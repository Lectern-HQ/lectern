"""Compare the mlx-whisper and whisper.cpp transcripts of one lecture (issue #27).

Usage:
  python compare.py <mlx.json> <mlx seconds> <whisper.cpp.json> <whisper.cpp seconds>
                    [--break START END] [--names "Name One,Name Two"]

Prints a Markdown table: speed, words, loops, text inside the break, names found.
"""

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "pipeline"))

from lectern import longest_identical_run, repeated_short_lines  # noqa: E402
from segments import load  # noqa: E402


def words_between(segments, start, end):
    """Words of the segments that overlap [start, end], for example the break."""
    return sum(len(text.split()) for s, e, text in segments if s < end and e > start)


def names_found(segments, names):
    """Which of the expected names appear at least once, as whole words, ignoring case."""
    text = " ".join(t for _, _, t in segments)
    return [n for n in names if re.search(rf"\b{re.escape(n)}\b", text, re.IGNORECASE)]


def metrics(segments, seconds, audio_seconds, break_window=None, names=()):
    lines = [t for _, _, t in segments if t]
    result = {
        "processing time": f"{seconds:.0f} s",
        "speed (audio / processing)": f"{audio_seconds / seconds:.1f}x" if seconds else "-",
        "segments": len(lines),
        "words": sum(len(t.split()) for t in lines),
        "longest run of one identical line": longest_identical_run(lines),
        "short lines repeated 5+ times": len(repeated_short_lines(lines)),
    }
    if break_window:
        result["words inside the break"] = words_between(segments, *break_window)
    if names:
        result["names found"] = f"{len(names_found(segments, names))}/{len(names)}"
    return result


def table(columns):
    """Markdown table with one row per metric and one column per engine."""
    engines = list(columns)
    rows = [f"| | {' | '.join(engines)} |", f"|---|{'---|' * len(engines)}"]
    for key in columns[engines[0]]:
        rows.append(f"| {key} | {' | '.join(str(columns[e][key]) for e in engines)} |")
    return "\n".join(rows)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("mlx_json")
    parser.add_argument("mlx_seconds", type=float)
    parser.add_argument("cpp_json")
    parser.add_argument("cpp_seconds", type=float)
    parser.add_argument("--audio-seconds", type=float, required=True)
    parser.add_argument("--break", dest="break_window", type=float, nargs=2)
    parser.add_argument("--names", default="")
    args = parser.parse_args(argv)
    names = [n.strip() for n in args.names.split(",") if n.strip()]

    columns = {
        "mlx-whisper": metrics(load(args.mlx_json, "mlx"), args.mlx_seconds,
                               args.audio_seconds, args.break_window, names),
        "whisper.cpp": metrics(load(args.cpp_json, "whisper.cpp"), args.cpp_seconds,
                               args.audio_seconds, args.break_window, names),
    }
    print(table(columns))


if __name__ == "__main__":
    main()
