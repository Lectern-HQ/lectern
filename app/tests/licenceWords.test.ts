import { afterEach, describe, expect, it } from "vitest";

import { freeNote, needsPlanWords } from "../src/job/licence";
import { setPlatform } from "../src/job/platform";
import { NO_KEYCHAIN } from "./answers";

describe("where the licence's record is kept, as each system words it", () => {
  afterEach(() => setPlatform("macos"));

  it("names the Keychain and the Mac's question on macOS", () => {
    expect(needsPlanWords(NO_KEYCHAIN)).toEqual({
      title: "Lectern needs access to the Keychain",
      body: "Lectern keeps your licence and your free lectures in the Keychain. Press Try again, then choose Always Allow when your Mac asks.",
    });
  });

  it("names Windows Credential Manager on Windows, with no question to answer", () => {
    setPlatform("windows");
    expect(needsPlanWords(NO_KEYCHAIN)).toEqual({
      title: "Lectern needs access to Windows Credential Manager",
      body: "Lectern keeps your licence and your free lectures in Windows Credential Manager. Press Try again.",
    });
    expect(freeNote(NO_KEYCHAIN)).toBe("Lectern keeps your licence and your free lectures in Windows Credential Manager. Press Try again.");
  });
});
