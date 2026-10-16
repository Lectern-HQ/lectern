import { describe, expect, it } from "vitest";

import { sentence } from "../src/job/messages";
import { EXPORTS, SUBTITLE_EXTENSIONS } from "../src/job/exports";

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
