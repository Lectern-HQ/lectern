/**
 * No function in `src/` (a top-level or nested `function`, or an arrow function stored in a
 * `const`) is longer than 50 lines or takes more than 5 parameters. This test fails
 * otherwise, so the rule holds as the code grows, as clippy does for the Rust side.
 */

import { describe, expect, it } from "vitest";

/** Every source file in `src/`, as text, keyed by its path. */
const SOURCES = import.meta.glob<string>("../src/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The most lines a function may have, from its first line to its closing brace. */
const MAX_LINES = 50;
/** The most parameters a function may take. */
const MAX_PARAMS = 5;
/** The start of a function: `function name(` or `const name = (`, with what follows. */
const START = /^\s*(?:export\s+)?(?:async\s+)?(?:function\s+(\w+)\s*(?:<[^>]*>)?\s*\(|const\s+(\w+)\s*=\s*(?:async\s*)?\()(.*)$/;

/** The line index where the block opened at or after `from` closes, by counting braces. */
function blockEnd(lines: string[], from: number): number {
  let depth = 0;
  let opened = false;
  for (let i = from; i < lines.length; i++) {
    depth += (lines[i].match(/\{/g) ?? []).length - (lines[i].match(/\}/g) ?? []).length;
    opened ||= lines[i].includes("{");
    if (opened && depth <= 0) return i;
  }
  return lines.length - 1;
}

/** How many parameters the list starting with `rest` (the text after the opening `(`) has. */
function paramCount(rest: string): number {
  let depth = 1;
  let list = "";
  for (const c of rest) {
    depth += "([{<".includes(c) ? 1 : ")]}>".includes(c) ? -1 : 0;
    if (depth === 0) break;
    list += c;
  }
  const top = list.replace(/[([{<][^)\]}>]*[)\]}>]/g, "");
  return top.trim() ? top.split(",").filter((p) => p.trim()).length : 0;
}

/** `file:line: name (why)` for each function over a limit. */
export function overLimits(file: string, text: string): string[] {
  const lines = text.split("\n");
  const found: string[] = [];
  lines.forEach((line, index) => {
    const start = START.exec(line);
    if (!start) return;
    const name = start[1] ?? start[2];
    const length = blockEnd(lines, index) - index + 1;
    const params = paramCount(start[3]);
    if (length > MAX_LINES) found.push(`${file}:${index + 1}: ${name} (${length} lines)`);
    if (params > MAX_PARAMS) found.push(`${file}:${index + 1}: ${name} (${params} parameters)`);
  });
  return found;
}

describe("function limits", () => {
  it("hold for every function in src/", () => {
    const files = Object.entries(SOURCES);
    expect(files.length).toBeGreaterThan(10);
    expect(files.flatMap(([file, text]) => overLimits(file, text))).toEqual([]);
  });

  it("catch a long function and one with too many parameters", () => {
    const long = ["function big() {", ...Array(50).fill("  work();"), "}"].join("\n");
    expect(overLimits("a.ts", long)).toEqual(["a.ts:1: big (52 lines)"]);
    const many = "export function many(a: number, b: Map<string, number>, c, d, e, f) {\n}";
    expect(overLimits("b.ts", many)).toEqual(["b.ts:1: many (6 parameters)"]);
    const ok = "const fine = ({ a, b, c, d, e, f }: Props, g: (x: number, y: number) => void) => {\n};";
    expect(overLimits("c.ts", ok)).toEqual([]);
  });
});
