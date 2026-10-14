/**
 * Every top-level function, component, constant and type in `src/`, and every field of an
 * interface, has a JSDoc comment (`/** ... *\/`). This test fails otherwise, so the rule
 * holds as the code grows.
 */

import { describe, expect, it } from "vitest";

/** Every source file in `src/`, as text, keyed by its path. */
const SOURCES = import.meta.glob<string>("../src/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});
const DECLARATION = /^(export\s+)?(default\s+)?(async\s+)?(function|const|let|interface|type|class|enum)\s+\w+/;
const FIELD = /^\s+(readonly\s+)?\w+\??:/;

/** Whether the line right above `index` ends a JSDoc comment (a file's opening comment,
 *  followed by a blank line, does not count for the first declaration). */
function hasDocAbove(lines: string[], index: number): boolean {
  return index > 0 && lines[index - 1].trim().endsWith("*/");
}

/** `file:line: code` for each declaration or interface field without a JSDoc comment. */
export function undocumented(file: string, text: string): string[] {
  const lines = text.split("\n");
  const missing: string[] = [];
  let inInterface = false;
  lines.forEach((line, index) => {
    if (/^(export\s+)?interface\s+\w+/.test(line)) inInterface = true;
    else if (inInterface && line.startsWith("}")) inInterface = false;
    const needsDoc = DECLARATION.test(line) || (inInterface && FIELD.test(line));
    if (needsDoc && !hasDocAbove(lines, index)) missing.push(`${file}:${index + 1}: ${line.trim()}`);
  });
  return missing;
}

describe("doc comments", () => {
  it("are on every declaration and interface field in src/", () => {
    const files = Object.entries(SOURCES);
    expect(files.length).toBeGreaterThan(20);
    const missing = files.flatMap(([path, text]) => undocumented(path.replace("../src/", ""), text));
    expect(missing).toEqual([]);
  });

  it("are checked by this test, which catches a missing one", () => {
    const text = "/** File. */\n\nexport function a() {}\n/** Documented. */\nexport interface B {\n  field: string;\n}\n";
    expect(undocumented("x.ts", text)).toEqual(["x.ts:3: export function a() {}", "x.ts:6: field: string;"]);
  });
});
