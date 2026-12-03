import { afterEach, describe, expect, it } from "vitest";

import { computerName, onWindows, setPlatform, showInFolderLabel } from "../src/job/platform";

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
