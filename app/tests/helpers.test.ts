import { describe, expect, it } from "vitest";

import { sentence } from "../src/job/messages";
import { EXPORTS, SUBTITLE_EXTENSIONS } from "../src/job/exports";
import { planLine } from "../src/job/licence";
import type { LicenceView, PlanView } from "../src/api/tauri";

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

describe("the licence line after a plan ended", () => {
  const ended: PlanView = { plan: "yearly", email: "sam@example.com", expires: "2027-03-12", ended: true };
  const line = (fields: Partial<LicenceView>) =>
    planLine(
      { freeLeft: 0, freeTotal: 3, mayTranscribe: false, keychainUnreadable: false, plan: ended, notice: null, ...fields },
      ended,
      false,
    );

  it("says the free lectures are used", () => {
    expect(line({})).toBe(
      "It ended on 12 March 2027. You are back on the free lectures, and all 3 are used. Your transcripts stay yours.",
    );
  });

  it("counts the free lectures still left, for a key entered before they were used", () => {
    expect(line({ freeLeft: 2, mayTranscribe: true })).toBe(
      "It ended on 12 March 2027. You are back on the free lectures, 2 of 3 left. Your transcripts stay yours.",
    );
  });

  it("asks for the Keychain when the free lectures could not be counted", () => {
    expect(line({ keychainUnreadable: true })).toBe(
      "It ended on 12 March 2027. Lectern keeps your licence and your free lectures in the Keychain. Press Try again, then choose Always Allow when your Mac asks.",
    );
  });
});
