import { afterEach, describe, expect, it } from "vitest";

import { freeCount, freeSummary, keychainHint, needsPlanWords } from "../src/job/licence";
import { setPlatform } from "../src/job/platform";
import { NO_KEYCHAIN } from "./answers";

describe("where the licence's record is kept, as each system words it", () => {
  afterEach(() => setPlatform("macos"));

  it("names the Keychain and the Mac's question on macOS", () => {
    expect(needsPlanWords(NO_KEYCHAIN)).toEqual({
      title: "Lectern needs access to the Keychain",
      body: "Lectern keeps your licence and your free lectures in the Keychain. Press Try again, then choose Always Allow when your Mac asks.",
    });
    expect(freeCount(NO_KEYCHAIN)).toBe("Needs Keychain access");
  });

  it("names Windows Credential Manager on Windows, with no question to answer", () => {
    setPlatform("windows");
    expect(needsPlanWords(NO_KEYCHAIN)).toEqual({
      title: "Lectern needs access to Windows Credential Manager",
      body: "Lectern keeps your licence and your free lectures in Windows Credential Manager. Press Try again.",
    });
    expect(freeSummary(NO_KEYCHAIN)).toBe("Lectern needs access to Windows Credential Manager to count your free lectures.");
    expect(freeCount(NO_KEYCHAIN)).toBe("Needs Credential Manager access");
    expect(keychainHint()).toBe("Press Try again.");
  });
});
