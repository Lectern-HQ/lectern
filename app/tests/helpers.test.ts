import { describe, expect, it } from "vitest";

import { sentence } from "../src/job/messages";
import { extension, fileName } from "../src/job/paths";

describe("error sentences", () => {
  it("start with a capital and end with a full stop", () => {
    expect(sentence("your login has expired")).toBe("Your login has expired.");
    expect(sentence("Not found!")).toBe("Not found!");
  });

  it("say something even without a message", () => {
    expect(sentence("")).toBe("Something went wrong.");
  });
});

describe("paths for display", () => {
  it("show the file name and its extension", () => {
    const path = "/Users/someone/Documents/Lectern Transcripts/2026-10-14 Macro (1).srt";
    expect(fileName(path)).toBe("2026-10-14 Macro (1).srt");
    expect(extension(path)).toBe(".srt");
  });

  it("handle Windows paths and names without an extension", () => {
    expect(fileName("C:\\Users\\someone\\a.txt")).toBe("a.txt");
    expect(extension("C:\\Users\\someone\\a.txt")).toBe(".txt");
    expect(extension("/x/README")).toBe("");
    expect(extension("/x/.hidden")).toBe("");
  });
});
