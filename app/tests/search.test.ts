import { describe, expect, it } from "vitest";

import { countMatches, matches, splitMatches } from "../src/job/search";
import { formatDay, formatDuration } from "../src/job/units";

describe("search in the transcript", () => {
  it("cuts the text at each match, in any case, the matches at the odd places", () => {
    expect(splitMatches("Rate and rate.", "rate")).toEqual(["", "Rate", " and ", "rate", "."]);
    expect(splitMatches("abc", " ")).toEqual(["abc"]);
    expect(splitMatches("abc", "x")).toEqual(["abc"]);
    expect(countMatches("aaa", "a")).toBe(3);
    expect(matches("Droit des obligations", "DROIT")).toBe(true);
    expect(matches("Droit", "physics")).toBe(false);
    expect(matches("Droit", "  ")).toBe(true);
  });

  it("takes every character of the search as it is", () => {
    expect(splitMatches("Is f(x) = a.b? f(x)", "f(x)")).toEqual(["Is ", "f(x)", " = a.b? ", "f(x)", ""]);
    expect(countMatches("aXb", "a.b")).toBe(0);
    expect(countMatches("[1/2] \\ {n} ^$*+?|", "[1/2] \\ {n} ^$*+?|")).toBe(1);
  });

  it("marks the right letters after one whose small form is longer", () => {
    expect(splitMatches("İİİ taux", "TAUX")).toEqual(["İİİ ", "taux", ""]);
  });
});

describe("search without accents", () => {
  /** The same word stored with each accent as a character of its own. */
  const apart = "Genève".normalize("NFD");

  it("finds a word with or without its accents, typed or stored either way", () => {
    for (const text of ["Genève", apart, "Geneve"]) {
      for (const query of ["geneve", "Genève", "GENÈVE", apart]) expect(matches(text, query)).toBe(true);
    }
    expect(matches("Genève", "genova")).toBe(false);
    expect(countMatches("Été, ete, ÉTÉ", "été")).toBe(3);
  });

  it("marks the letters as they are written, with the accents that belong to them", () => {
    expect(splitMatches("À Genève, déjà", "geneve")).toEqual(["À ", "Genève", ", déjà"]);
    expect(splitMatches(`À ${apart}, déjà`, "gene")).toEqual(["À ", apart.slice(0, 5), "ve, déjà"]);
    expect(splitMatches("Ngữ pháp", "ngu")).toEqual(["", "Ngữ", " pháp"]);
  });

  it("keeps apart what is no accent on a letter", () => {
    expect(matches("a ≠ b", "≠")).toBe(true);
    expect(matches("a = b", "≠")).toBe(false);
    expect(matches("がく", "が")).toBe(true);
    expect(matches("한국", "한")).toBe(true);
    expect(splitMatches("abc", "\u0301")).toEqual(["abc"]);
  });
});

describe("the transcript's length and day", () => {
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
