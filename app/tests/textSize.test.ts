/**
 * No text in the app is smaller than 13px, Luca's minimum (issue #274). Every size is set in
 * `src/styles`, never inline, so this test reads those files and fails on any `font-size` or
 * size token below it.
 */

import { describe, expect, it } from "vitest";

/** Every stylesheet in `src/styles`, as text, keyed by its path. */
const STYLES = import.meta.glob<string>("../src/styles/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The smallest text size, in pixels. */
const MIN_PX = 13;
/** A font size in pixels, alone as the size part of the `font` shorthand, or as a token. */
const SIZE = /(?:font(?:-size)?|--fs-[\w-]+):\s*(?:[^;}]*?\s)?(\d+(?:\.\d+)?)px/g;

describe("text size", () => {
  it(`is at least ${MIN_PX}px everywhere`, () => {
    const small = Object.entries(STYLES).flatMap(([file, text]) =>
      [...text.matchAll(SIZE)].filter(([, px]) => Number(px) < MIN_PX).map(([rule]) => `${file}: ${rule}`),
    );
    expect(Object.keys(STYLES).length).toBeGreaterThan(0);
    expect(small).toEqual([]);
  });
});
