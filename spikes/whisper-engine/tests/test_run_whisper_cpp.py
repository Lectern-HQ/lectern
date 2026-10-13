"""Tests of the whisper.cpp runner, on generated data only."""

import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import run_whisper_cpp  # noqa: E402


class RunWhisperCppTest(unittest.TestCase):
    def test_build_enables_metal(self):
        configure, build = run_whisper_cpp.build_commands("src")
        self.assertIn("-DGGML_METAL=ON", configure)
        self.assertIn("whisper-cli", build)

    def test_transcription_uses_vad_and_no_previous_text(self):
        command = run_whisper_cpp.transcribe_command("cli", "m.bin", "vad.bin", "a.wav", "en", "out")
        self.assertEqual(command[command.index("--max-context") + 1], "0")
        self.assertEqual(command[command.index("--vad-model") + 1], "vad.bin")
        self.assertEqual(command[command.index("--language") + 1], "en")
        self.assertIn("--output-json", command)

    def test_wrong_arguments_show_the_usage(self):
        with self.assertRaises(SystemExit):
            run_whisper_cpp.main(["nonsense"])

    def test_run_records_the_processing_time(self):
        with tempfile.TemporaryDirectory() as folder:
            out = str(Path(folder) / "out")
            with contextlib.redirect_stdout(io.StringIO()):
                seconds = run_whisper_cpp.timed([sys.executable, "-c", "pass"])
            self.assertGreaterEqual(seconds, 0)
            original = run_whisper_cpp.transcribe_command
            run_whisper_cpp.transcribe_command = lambda *args: [sys.executable, "-c", "pass"]
            try:
                with contextlib.redirect_stdout(io.StringIO()):
                    run_whisper_cpp.main(["run", "cli", "m", "v", "a.wav", "en", out])
            finally:
                run_whisper_cpp.transcribe_command = original
            self.assertTrue(Path(f"{out}.seconds").read_text().strip())



if __name__ == "__main__":
    unittest.main()
