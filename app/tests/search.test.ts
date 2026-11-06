import { describe, expect, it } from "vitest";

import { countMatches, matches, splitMatches } from "../src/job/search";
import { formatDay, formatDuration } from "../src/job/units";

describe("search in the transcript", () => {
  it("cuts the text at each match, in any case, numbering from the given start", () => {
    expect(splitMatches("Rate and rate.", "rate", 4)).toEqual([
      { text: "Rate", match: 4 },
      { text: " and " },
      { text: "rate", match: 5 },
      { text: "." },
    ]);
    expect(splitMatches("abc", " ")).toEqual([{ text: "abc" }]);
    expect(splitMatches("abc", "x")).toEqual([{ text: "abc" }]);
    expect(countMatches("aaa", "a")).toBe(3);
    expect(matches("Droit des obligations", "DROIT")).toBe(true);
    expect(matches("Droit", "physics")).toBe(false);
    expect(matches("Droit", "  ")).toBe(true);
  });
});

describe("the transcript's chips", () => {
  it("write the length and the day as the design does", () => {
    expect(formatDuration(6300)).toBe("1h 45min");
    expect(formatDuration(3120)).toBe("52 min");
    expect(formatDuration(3600)).toBe("1h 00min");
    expect(formatDuration(7320)).toBe("2h 02min");
    expect(formatDay("2026-10-13")).toBe("13 Oct 2026");
    expect(formatDay("2026-09-01")).toBe("1 Sep 2026");
  });

  it("write a plan's day with the month in full", () => {
    expect(formatDay("2027-03-12", true)).toBe("12 March 2027");
    expect(formatDay("2026-09-01", true)).toBe("1 September 2026");
  });
});
