"""Build whisper.cpp with Metal and transcribe one audio file with it (issue #26).

Usage:
  python run_whisper_cpp.py build <whisper.cpp source folder>
  python run_whisper_cpp.py run <whisper-cli> <model.bin> <vad model.bin> <audio.wav> <language> <out base>

`run` writes <out base>.json/.txt/.srt and <out base>.seconds (processing time).

Settings, compared with the mlx-whisper ones of the former command line prototype:
- condition_on_previous_text=False   ->  --max-context 0 (same effect)
- long silences skipped by ffmpeg    ->  --vad with the Silero model (whisper.cpp's own)
- compression_ratio_threshold=2.0    ->  no equivalent; whisper.cpp only has an entropy
                                         threshold (--entropy-thold, default 2.4)
- hallucination_silence_threshold    ->  no equivalent; VAD removes the silences instead
"""

import subprocess
import sys
import time
from pathlib import Path


def build_commands(source):
    build = Path(source) / "build"
    return [
        ["cmake", "-S", source, "-B", build, "-DGGML_METAL=ON", "-DCMAKE_BUILD_TYPE=Release"],
        ["cmake", "--build", build, "--config", "Release", "-j", "--target", "whisper-cli"],
    ]


def transcribe_command(cli, model, vad_model, wav, language, out_base):
    return [
        cli, "--model", model, "--file", wav, "--language", language,
        "--vad", "--vad-model", vad_model,
        "--max-context", "0",
        "--suppress-nst",
        "--output-json", "--output-txt", "--output-srt",
        "--output-file", out_base,
        "--no-prints",
    ]


def timed(command):
    started = time.monotonic()
    subprocess.run([str(c) for c in command], check=True)
    return time.monotonic() - started


def main(argv):
    if argv[:1] == ["build"] and len(argv) == 2:
        for command in build_commands(argv[1]):
            timed(command)
    elif argv[:1] == ["run"] and len(argv) == 7:
        seconds = timed(transcribe_command(*argv[1:]))
        Path(f"{argv[6]}.seconds").write_text(f"{seconds:.1f}\n")
        print(f"whisper.cpp took {seconds:.0f} s")
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
