import { describe, expect, it } from "vitest";

import { nextStep } from "../src/job/nextStep";
import { ASKS_FOR_KEY, FREE_USED, linkWith, NO_KEYCHAIN, NO_PLAN, NOT_A_LINK, PLAN_ENDED, plan, USABLE_LINK, WILL_LOG_IN } from "./answers";

describe("what Transcribe leads to", () => {
  it("waits for a link that can be used and for the free lectures to be counted, tick or not", () => {
    for (const allowed of [true, false]) {
      expect(nextStep(allowed, NO_PLAN, undefined)).toBe("wait");
      expect(nextStep(allowed, NO_PLAN, NOT_A_LINK)).toBe("wait");
      expect(nextStep(allowed, NO_KEYCHAIN, USABLE_LINK)).toBe("wait");
    }
  });

  it("goes on with a plan while the Keychain cannot be read, as Rust does", () => {
    expect(nextStep(true, { ...NO_KEYCHAIN, mayTranscribe: true, plan: plan() }, USABLE_LINK)).toBe("start");
  });

  it("asks for the tick before anything else", () => {
    for (const check of [USABLE_LINK, WILL_LOG_IN, ASKS_FOR_KEY, null]) {
      for (const licence of [NO_PLAN, FREE_USED, null, undefined]) expect(nextStep(false, licence, check)).toBe("tick");
    }
  });

  it("asks for a plan before a login", () => {
    expect(nextStep(true, FREE_USED, WILL_LOG_IN)).toBe("needsPlan");
    expect(nextStep(true, PLAN_ENDED, USABLE_LINK)).toBe("needsPlan");
  });

  it("asks for a login inside the app, or warns before macOS asks for a browser's key", () => {
    expect(nextStep(true, NO_PLAN, WILL_LOG_IN)).toBe("logIn");
    expect(nextStep(true, NO_PLAN, ASKS_FOR_KEY)).toBe("permission");
  });

  it("starts with any other login, and when the link or the licence could not be checked", () => {
    const cases = [
      USABLE_LINK,
      linkWith({ kind: "browserFound", browser: "Firefox", asksForKey: false }),
      linkWith({ kind: "browserNotFound", browser: "Firefox" }),
      linkWith({ kind: "browserNotChecked", browser: "Safari", needsAccess: true }),
      null,
    ];
    for (const check of cases) expect(nextStep(true, NO_PLAN, check)).toBe("start");
    expect(nextStep(true, null, USABLE_LINK)).toBe("start");
  });
});
