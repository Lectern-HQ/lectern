"""Tests of the pipeline's pure functions, on generated text only."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

import lectern  # noqa: E402


class LoopDetectionTest(unittest.TestCase):
    def test_blank_lines_and_spaces_are_ignored(self):
        self.assertEqual(lectern.transcript_lines(" a \n\n  b\n"), ["a", "b"])

    def test_longest_run_counts_back_to_back_repeats_only(self):
        self.assertEqual(lectern.longest_identical_run(["Yes.", "Yes.", "No.", "Yes."]), 2)
        self.assertEqual(lectern.longest_identical_run([]), 0)

    def test_short_lines_repeated_five_times_are_reported(self):
        lines = ["Thank you."] * 5 + ["Yes."] * 4 + ["A long line that is not short at all."] * 9
        self.assertEqual(lectern.repeated_short_lines(lines), [("Thank you.", 5)])


class NamesAndTimesTest(unittest.TestCase):
    def test_safe_name_drops_dots_and_unsafe_characters(self):
        self.assertEqual(lectern.safe_name("Macro 2.1: Keynes / IS-LM"), "Macro 21 Keynes IS-LM")
        self.assertEqual(lectern.safe_name("..."), "lecture")

    def test_times_are_formatted_past_one_hour(self):
        self.assertEqual(lectern.fmt_time(3725.9), "1:02:05")


if __name__ == "__main__":
    unittest.main()
