"""Tests of the transcript comparison, on generated data only."""

import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import compare  # noqa: E402
import segments  # noqa: E402

MLX = {"segments": [
    {"start": 0.0, "end": 2.0, "text": " Good morning, Mundell-Fleming today."},
    {"start": 2400.0, "end": 2402.0, "text": " Thank you."},
    {"start": 3400.0, "end": 3405.0, "text": " Okay, let's continue please."},
]}
CPP = {"transcription": [
    {"offsets": {"from": 0, "to": 2000}, "text": " Good morning, Mandel Fleming today."},
    {"offsets": {"from": 3400000, "to": 3405000}, "text": " Okay, let's continue please."},
]}


class SegmentsTest(unittest.TestCase):
    def test_both_formats_give_the_same_shape(self):
        self.assertEqual(segments.from_mlx(MLX)[0], (0.0, 2.0, "Good morning, Mundell-Fleming today."))
        self.assertEqual(segments.from_whisper_cpp(CPP)[1], (3400.0, 3405.0, "Okay, let's continue please."))

    def test_load_reads_a_file_for_each_engine(self):
        with tempfile.TemporaryDirectory() as folder:
            for engine, data in [("mlx", MLX), ("whisper.cpp", CPP)]:
                path = Path(folder) / f"{engine}.json"
                path.write_text(json.dumps(data))
                self.assertEqual(len(segments.load(path, engine)), len(next(iter(data.values()))))


class CompareTest(unittest.TestCase):
    def test_words_inside_the_break_are_counted(self):
        segs = segments.from_mlx(MLX)
        self.assertEqual(compare.words_between(segs, 2321, 3370), 2)
        self.assertEqual(compare.words_between(segments.from_whisper_cpp(CPP), 2321, 3370), 0)

    def test_names_must_match_as_whole_words(self):
        segs = [(0, 1, "Mundell-Fleming and Eichengreenish")]
        self.assertEqual(compare.names_found(segs, ["mundell-fleming", "Eichengreen"]), ["mundell-fleming"])

    def test_metrics_report_speed_loops_break_and_names(self):
        segs = [(i, i + 1, "Yes.") for i in range(12)]
        result = compare.metrics(segs, seconds=100, audio_seconds=6000, break_window=(0, 5), names=["Temin"])
        self.assertEqual(result["speed (audio / processing)"], "60.0x")
        self.assertEqual(result["longest run of one identical line"], 12)
        self.assertEqual(result["short lines repeated 5+ times"], 1)
        self.assertEqual(result["words inside the break"], 5)
        self.assertEqual(result["names found"], "0/1")

    def test_zero_seconds_does_not_divide_by_zero(self):
        self.assertEqual(compare.metrics([], 0, 60)["speed (audio / processing)"], "-")

    def test_table_has_one_column_per_engine(self):
        text = compare.table({"a": {"words": 1}, "b": {"words": 2}})
        self.assertEqual(text.splitlines(), ["| | a | b |", "|---|---|---|", "| words | 1 | 2 |"])

    def test_main_prints_the_comparison(self):
        with tempfile.TemporaryDirectory() as folder:
            mlx, cpp = Path(folder) / "mlx.json", Path(folder) / "cpp.json"
            mlx.write_text(json.dumps(MLX))
            cpp.write_text(json.dumps(CPP))
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                compare.main([str(mlx), "400", str(cpp), "200", "--audio-seconds", "6000",
                              "--break", "2321", "3370", "--names", "Mundell-Fleming"])
        self.assertIn("| words inside the break | 2 | 0 |", out.getvalue())
        self.assertIn("| names found | 1/1 | 0/1 |", out.getvalue())


if __name__ == "__main__":
    unittest.main()
