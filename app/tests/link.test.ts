import { describe, expect, it } from "vitest";

import { shownLink } from "../src/job/link";

describe("shownLink", () => {
  it.each([
    ["https://mediaserver.unige.ch/play/311754?token=secret#t=3", "mediaserver.unige.ch/play/311754"],
    ["https://user:secret@a.ch/", "a.ch"],
    ["not a link?token=secret", "not a link"],
    ["", ""],
  ])("shows %s as %s, never its query", (link, shown) => {
    expect(shownLink(link)).toBe(shown);
  });
});
