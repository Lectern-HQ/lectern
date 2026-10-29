import { describe, expect, it } from "vitest";

import { sentence } from "../src/job/messages";
import { EXPORTS, SUBTITLE_EXTENSIONS } from "../src/job/exports";
import { checkedLine } from "../src/job/updateView";

describe("error sentences", () => {
  it("start with a capital and end with a full stop", () => {
    expect(sentence("your login has expired")).toBe("Your login has expired.");
    expect(sentence("Not found!")).toBe("Not found!");
  });

  it("say something even without a message", () => {
    expect(sentence("")).toBe("Something went wrong.");
  });
});

describe("export formats", () => {
  it("come from the shared list, the subtitles named for the finished screen", () => {
    expect(EXPORTS.map((e) => e.format)).toEqual(["txt", "srt", "vtt"]);
    expect(SUBTITLE_EXTENSIONS).toBe(".srt, .vtt");
  });
});

describe("the last update check", () => {
  it("says today with the time, or the day once it was another day", () => {
    const at = new Date(2026, 9, 30, 14, 2);
    expect(checkedLine(at, new Date(2026, 9, 30, 18, 0))).toBe("Last checked today at 14:02.");
    expect(checkedLine(at, new Date(2026, 9, 31, 9, 0))).toBe("Last checked on 30 Oct 2026 at 14:02.");
  });
});
