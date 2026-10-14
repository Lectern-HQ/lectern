"""Signs of a repetition loop in a transcript, used by compare.py."""

import collections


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
