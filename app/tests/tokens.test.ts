/** Every `var(--name)` in the styles is a token of `tokens.css`, or one of the two that
 *  `HighlightTitle` sets itself; a misspelt one would silently draw nothing. */

import { describe, expect, it } from "vitest";

const SHEETS = import.meta.glob<string>("../src/styles/*.css", { query: "?raw", import: "default", eager: true });

/** Set on the element that uses them, not in `tokens.css`. */
const SET_IN_PLACE = ["--done", "--rest"];

describe("the design's tokens", () => {
  const all = Object.values(SHEETS).join("\n");
  const defined = new Set([...SHEETS["../src/styles/tokens.css"].matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name));
  const used = new Set([...all.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name));

  it("are defined when used", () => {
    expect([...used].filter((name) => !defined.has(name) && !SET_IN_PLACE.includes(name))).toEqual([]);
  });

  it("are used when defined", () => {
    expect([...defined].filter((name) => !used.has(name))).toEqual([]);
  });
});
