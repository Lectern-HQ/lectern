/**
 * No stretch of code is written twice: the same 6 meaningful lines (blank lines, comments,
 * imports and lines of only brackets left out) may not appear in two places in `src/` or in
 * the Rust app's code outside its tests. This test fails otherwise; repeated code belongs in
 * one shared function. Duplicated behaviour written differently is not caught here and is
 * checked in review.
 */

import { describe, expect, it } from "vitest";

/** The interface's and the Rust app's source files, as text, keyed by path. */
const SOURCES = {
  ...import.meta.glob<string>("../src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }),
  ...import.meta.glob<string>("../src-tauri/src/**/*.rs", { query: "?raw", import: "default", eager: true }),
};

/** How many meaningful lines in a row count as a repeat. */
const WINDOW = 6;
/** Lines that carry no logic of their own. */
const SKIPPED = /^(\/\/|\/\*|\*|import\s|use\s|pub use\s|mod\s|pub mod\s|#\[|[\s(){}[\];,.>]*$)/;

/** A meaningful line and where it is. */
interface Line {
  /** The line, trimmed. */
  readonly text: string;
  /** `file:line`. */
  readonly at: string;
}

/** The line that opens a Rust file's tests module, after its `#[cfg(test)]`. */
const TESTS_MODULE = /^(pub(\([\w:]+\))?\s+)?mod tests\b/;

/** Where a Rust file's tests module starts: a `#[cfg(test)]` line followed by `mod tests`, not
 *  any earlier test-only line such as one before `mod contract;`. -1 if there is none. */
function testsStart(lines: readonly string[]): number {
  return lines.findIndex((line, i) => line.trim() === "#[cfg(test)]" && TESTS_MODULE.test(lines[i + 1]?.trim() ?? ""));
}

/** The meaningful lines of `text`; a Rust file's tests module is left out, also when it is a
 *  `tests.rs` file of its own. */
export function meaningful(file: string, text: string): Line[] {
  if (file.endsWith("/tests.rs")) return [];
  const all = text.split("\n");
  const end = file.endsWith(".rs") ? testsStart(all) : -1;
  return all
    .slice(0, end < 0 ? all.length : end)
    .map((line, index) => ({ text: line.trim(), at: `${file}:${index + 1}` }))
    .filter((line) => !SKIPPED.test(line.text));
}

/** `first and second` for each stretch of `WINDOW` lines found in two places. */
export function repeats(files: Record<string, string>): string[] {
  const seen = new Map<string, string>();
  const found: string[] = [];
  let last = "";
  for (const [file, text] of Object.entries(files)) {
    const lines = meaningful(file, text);
    for (let i = 0; i + WINDOW <= lines.length; i++) {
      const key = lines.slice(i, i + WINDOW).map((l) => l.text).join("\n");
      const first = seen.get(key);
      if (first === undefined) seen.set(key, lines[i].at);
      else if (first !== last) found.push(`${first} and ${lines[i].at}`);
      if (first !== undefined) last = first;
    }
  }
  return found;
}

describe("duplicated code", () => {
  it("is not in src/ or the Rust app", () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(40);
    expect(repeats(SOURCES)).toEqual([]);
  });

  it("reads a Rust file up to its tests module, past an earlier test-only line", () => {
    const rust = [
      "#[cfg(test)]",
      "mod contract;",
      "pub fn checked() -> u8 {",
      "    1",
      "}",
      "#[cfg(test)]",
      "pub(crate) mod tests {",
      "    fn skipped() {}",
      "}",
    ].join("\n");
    expect(meaningful("a.rs", rust).map((line) => line.text)).toEqual(["pub fn checked() -> u8 {", "1"]);
    expect(meaningful("b.rs", "#[cfg(test)]\nmod tests {\n    fn skipped() {}\n}").map((l) => l.text)).toEqual([]);
    expect(meaningful("b/tests.rs", "fn skipped() {}")).toEqual([]);
  });

  it("is found across files, without counting comments or brackets", () => {
    const body = ["const a = load();", "// a note", "if (a) {", "  save(a);", "}", "send(a);", "log(a);", "done(a);"];
    const found = repeats({ "a.ts": body.join("\n"), "b.ts": ["other();", ...body].join("\n") });
    expect(found).toEqual(["a.ts:1 and b.ts:2"]);
    expect(repeats({ "c.ts": body.slice(0, 5).join("\n"), "d.ts": body.slice(0, 5).join("\n") })).toEqual([]);
  });
});
