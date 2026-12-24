/** Every `var(--name)` in the styles is a token of `tokens.css`; a misspelt one would silently
 *  draw nothing. */

import { describe, expect, it } from "vitest";

const SHEETS = import.meta.glob<string>("../src/styles/*.css", { query: "?raw", import: "default", eager: true });

/** The least contrast for what is not text (WCAG AA). */
const MIN_CONTRAST = 3;

/** How light the colour `hex` is, as WCAG counts it, from 0 to 1. */
function luminance(hex: string): number {
  const [r, g, b] = [0, 2, 4].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe("the design's tokens", () => {
  const all = Object.values(SHEETS).join("\n");
  const defined = new Set([...SHEETS["../src/styles/tokens.css"].matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name));
  const used = new Set([...all.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name));

  it("are defined when used", () => {
    expect([...used].filter((name) => !defined.has(name))).toEqual([]);
  });

  it("are used when defined", () => {
    expect([...defined].filter((name) => !used.has(name))).toEqual([]);
  });

  it.each([
    ["light", "an edge", "--edge", ["--bg", "--sunken"]],
    ["dark", "an edge", "--edge", ["--bg", "--sunken"]],
    ["light", "a progress bar's fill", "--on", ["--line"]],
    ["dark", "a progress bar's fill", "--on", ["--line"]],
  ])("in %s, draw %s that shows on what is behind it", (theme, _what, token, grounds) => {
    const [light, dark] = SHEETS["../src/styles/tokens.css"].split("@media");
    const lightness = (name: string) => luminance(new RegExp(`${name}: #(\\w{6})`).exec(theme === "dark" ? dark : light)![1]);
    for (const ground of grounds) {
      const [low, high] = [lightness(token), lightness(ground)].sort((a, b) => a - b);
      expect((high + 0.05) / (low + 0.05), ground).toBeGreaterThanOrEqual(MIN_CONTRAST);
    }
  });
});
