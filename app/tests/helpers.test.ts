import { describe, expect, it } from "vitest";

import { sentence } from "../src/job/messages";
import { displayFolder, fileName } from "../src/job/paths";

describe("error sentences", () => {
  it("start with a capital and end with a full stop", () => {
    expect(sentence("your login has expired")).toBe("Your login has expired.");
    expect(sentence(new Error("Not found!"))).toBe("Not found!");
  });

  it("say something even without a message", () => {
    expect(sentence({})).toBe("Something went wrong.");
    expect(sentence("")).toBe("Something went wrong.");
  });
});

describe("paths for display", () => {
  it("show the file name and the folder with the home folder as ~", () => {
    const path = "/Users/luca/Documents/Lectern Transcripts/2026-10-14 Macro (1).txt";
    expect(fileName(path)).toBe("2026-10-14 Macro (1).txt");
    expect(displayFolder(path)).toBe("~/Documents/Lectern Transcripts");
  });

  it("handle Windows paths", () => {
    const path = "C:\\Users\\luca\\Documents\\Lectern Transcripts\\a.txt";
    expect(fileName(path)).toBe("a.txt");
    expect(displayFolder(path)).toBe("~/Documents/Lectern Transcripts");
  });
});
