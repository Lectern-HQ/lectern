import { describe, expect, it } from "vitest";

import { checkLink, linkProblem } from "../src/job/link";

describe("checking a pasted link", () => {
  it("accepts an https link and gives its host in lower case", () => {
    expect(checkLink("  https://MediaServer.unige.ch/play/311754 ")).toEqual({
      ok: true,
      link: "https://MediaServer.unige.ch/play/311754",
      host: "mediaserver.unige.ch",
    });
  });

  it("refuses empty text, other schemes, non-links and links with a user name", () => {
    expect(checkLink("   ")).toEqual({ ok: false, reason: "empty" });
    expect(checkLink("http://example.com")).toEqual({ ok: false, reason: "not-https" });
    expect(checkLink("mediaserver.unige.ch/play/1")).toEqual({ ok: false, reason: "not-a-link" });
    expect(checkLink("https://user:pw@example.com/")).toEqual({ ok: false, reason: "not-a-link" });
  });

  it("explains the problem in words, and says nothing for empty text", () => {
    expect(linkProblem(checkLink(""))).toBeUndefined();
    expect(linkProblem(checkLink("https://a.ch"))).toBeUndefined();
    expect(linkProblem(checkLink("http://a.ch"))).toMatch(/https links only/);
    expect(linkProblem(checkLink("hello"))).toMatch(/does not look like a link/);
  });
});
