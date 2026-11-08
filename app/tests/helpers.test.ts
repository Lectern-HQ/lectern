import { describe, expect, it } from "vitest";

import { sentence } from "../src/job/messages";
import { EXPORTS, SUBTITLE_EXTENSIONS } from "../src/job/exports";
import { checkedLine } from "../src/job/updateView";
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

describe("the last update check", () => {
  it("says today with the time, or the day once it was another day", () => {
    const at = new Date(2026, 9, 30, 14, 2);
    expect(checkedLine(at, new Date(2026, 9, 30, 18, 0))).toBe("Last checked today at 14:02.");
    expect(checkedLine(at, new Date(2026, 9, 31, 9, 0))).toBe("Last checked on 30 Oct 2026 at 14:02.");
  });
});

describe("the licence line after a plan ended", () => {
  const ended: PlanView = { plan: "yearly", email: "sam@example.com", expires: "2027-03-12", ended: true, renews: true };
  const line = (fields: Partial<LicenceView>) =>
    planLine(
      { freeLeft: 0, freeTotal: 3, mayTranscribe: false, keychainUnreadable: false, plan: ended, notice: null, ...fields },
      ended,
      false,
    );

  it("says the free lectures are used, as drawn", () => {
    expect(line({})).toBe(
      "Your plan ended on 12 March 2027. Lectern is back on the free lectures, and they are used. Your transcripts stay yours and stay open.",
    );
  });

  it("counts the free lectures still left, for a key entered before they were used", () => {
    expect(line({ freeLeft: 2, mayTranscribe: true })).toBe(
      "Your plan ended on 12 March 2027. Lectern is back on the free lectures, and 2 of 3 are left. Your transcripts stay yours and stay open.",
    );
  });

  it("asks for the Keychain when the free lectures could not be counted", () => {
    expect(line({ keychainUnreadable: true })).toBe(
      "Your plan ended on 12 March 2027. Lectern is back on the free lectures. Lectern needs access to the Keychain to count your free lectures. Your transcripts stay yours and stay open.",
    );
  });
});
