import { afterEach, describe, expect, it } from "vitest";

import { computerName, findKey, onWindows, setPlatform, showInFolderLabel } from "../src/job/platform";

describe("the words that differ by system", () => {
  afterEach(() => setPlatform("macos"));

  it("keeps macOS's words until Rust names another system", () => {
    expect(onWindows()).toBe(false);
    expect(showInFolderLabel()).toBe("Show in Finder");
    expect(computerName()).toBe("Mac");
  });

  it("uses Windows' words on Windows", () => {
    setPlatform("windows");
    expect(onWindows()).toBe(true);
    expect(showInFolderLabel()).toBe("Show in folder");
    expect(computerName()).toBe("PC");
  });

  it("keeps macOS's words for a system it does not know", () => {
    setPlatform("windows");
    setPlatform("linux");
    expect(onWindows()).toBe(false);
  });
});

describe("the search's keys", () => {
  afterEach(() => setPlatform("macos"));

  /** What `key` with `held` asks of the search. */
  const asked = (key: string, held: KeyboardEventInit = {}) => findKey(new KeyboardEvent("keydown", { key, ...held }));

  it("are Command's on macOS", () => {
    expect(asked("f", { metaKey: true })).toBe("open");
    expect(asked("F", { metaKey: true })).toBe("open");
    expect(asked("g", { metaKey: true })).toBe("next");
    expect(asked("G", { metaKey: true, shiftKey: true })).toBe("previous");
    expect(asked("f", { ctrlKey: true })).toBeUndefined();
    expect(asked("f", { metaKey: true, ctrlKey: true })).toBeUndefined();
    expect(asked("f", { metaKey: true, altKey: true })).toBeUndefined();
    expect(asked("f", { metaKey: true, shiftKey: true })).toBeUndefined();
    expect(asked("F3")).toBeUndefined();
    expect(asked("f")).toBeUndefined();
    expect(asked("c", { metaKey: true })).toBeUndefined();
  });

  it("are Control's and F3 on Windows", () => {
    setPlatform("windows");
    expect(asked("f", { ctrlKey: true })).toBe("open");
    expect(asked("g", { ctrlKey: true })).toBe("next");
    expect(asked("F3")).toBe("next");
    expect(asked("F3", { shiftKey: true })).toBe("previous");
    expect(asked("F3", { ctrlKey: true })).toBeUndefined();
    expect(asked("f", { metaKey: true })).toBeUndefined();
  });
});
