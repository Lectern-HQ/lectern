"""Lists every function of the app with the first sentence of its doc comment, grouped by
what it does, for the review of duplicated behaviour before a pull request.

Code written twice is caught by app/tests/duplicates.test.ts; the same behaviour written
in a different way is not. Reading this list, sorted by description, shows two functions
that do one job. Run: python3 scripts/functions.py [word ...] (only lines with a word).
"""

import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent / "app"
SIDES = [
    (ROOT / "src-tauri" / "src", {".rs"}, r"\s*(?:pub(?:\([a-z]+\))?\s+)?(?:async\s+)?fn\s+(\w+)"),
    (ROOT / "src", {".ts", ".tsx"}, r"\s*(?:export\s+)?(?:async\s+)?function\s+(\w+)"),
]
DOC = re.compile(r"^\s*(///|/\*\*|\*)")


def doc_above(lines, index):
    """The doc comment right above line `index`, as one line."""
    parts = []
    j = index - 1
    while j >= 0 and (DOC.match(lines[j]) or lines[j].strip().startswith("#[")):
        if not lines[j].strip().startswith("#["):
            parts.insert(0, re.sub(r"^\s*(///|/\*\*|\*/|\*)\s?", "", lines[j]).replace("*/", "").strip())
        j -= 1
    return " ".join(p for p in parts if p)


def functions():
    """(description, place, name) for every function outside tests."""
    for root, suffixes, pattern in SIDES:
        for path in sorted(root.rglob("*")):
            if path.suffix not in suffixes:
                continue
            lines = path.read_text(encoding="utf-8").splitlines()
            end = next((i for i, l in enumerate(lines) if l.strip() == "#[cfg(test)]"), len(lines))
            for i in range(end):
                found = re.match(pattern, lines[i])
                if found:
                    place = f"{path.relative_to(ROOT)}:{i + 1}"
                    yield doc_above(lines, i).split(". ")[0], place, found.group(1)


def main():
    """Prints the list, sorted by description, keeping only lines with one of the words given."""
    words = [w.lower() for w in sys.argv[1:]]
    for description, place, name in sorted(functions()):
        line = f"{description}  [{name}, {place}]"
        if not words or any(w in line.lower() for w in words):
            print(line)


if __name__ == "__main__":
    main()
