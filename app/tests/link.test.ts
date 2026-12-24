import { describe, expect, it } from "vitest";

import { shownLink } from "../src/job/link";

describe("shownLink", () => {
  it.each([
    ["https://mediaserver.unige.ch/play/311754?token=secret#t=3", "mediaserver.unige.ch/play/311754"],
    ["https://user:secret@a.ch/", "a.ch"],
    ["https://a.ch/play/1;jsessionid=secret?t=3", "a.ch/play/1"],
    ["not a link?token=secret", "not a link"],
    ["", ""],
  ])("shows %s as %s, never what can hold a token", (link, shown) => {
    expect(shownLink(link)).toBe(shown);
  });
});
