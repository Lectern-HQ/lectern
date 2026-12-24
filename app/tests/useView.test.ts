import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useView } from "../src/hooks/useView";
import { TRANSCRIPT } from "./answers";

afterEach(cleanup);

/** The hook, with `go` to call it and settle. */
function start() {
  const { result } = renderHook(() => useView());
  return { now: () => result.current, go: (step: (view: ReturnType<typeof useView>) => void) => act(() => step(result.current)) };
}

describe("useView", () => {
  it("starts on the home page, where back does nothing", () => {
    const { now, go } = start();
    go((v) => v.back());
    expect(now().view).toBe("home");
  });

  it("goes back to where the user came from, and names it", () => {
    const { now, go } = start();
    go((v) => v.openSettings());
    go((v) => v.openPrivacy());
    expect([now().view, now().backLabel]).toEqual(["privacy", "Settings"]);
    go((v) => v.back());
    expect([now().view, now().backLabel]).toEqual(["settings", "Lectures"]);
    go((v) => v.back());
    go((v) => v.openPlans());
    expect([now().view, now().backLabel]).toEqual(["plans", "Lectures"]);
  });

  it("does not pile up pages that lead to each other", () => {
    const { now, go } = start();
    go((v) => v.openPlans());
    go((v) => v.openLicenceSettings());
    expect([now().view, now().settingsGroup, now().backLabel]).toEqual(["settings", "plan", "Plans"]);
    go((v) => v.openPlans());
    expect([now().view, now().backLabel]).toEqual(["plans", "Lectures"]);
  });

  it("opens a transcript from the home page, and goes home from anywhere", () => {
    const { now, go } = start();
    go((v) => v.openTranscript(TRANSCRIPT));
    expect([now().view, now().transcript, now().backLabel]).toEqual(["transcript", TRANSCRIPT, "Lectures"]);
    go((v) => v.home());
    expect(now().view).toBe("home");
  });

  it("opens the plans at the key field when asked for, and at their top otherwise", () => {
    const { now, go } = start();
    go((v) => v.openKeyEntry());
    expect([now().view, now().plansAtKey]).toEqual(["plans", true]);
    go((v) => v.openPlans());
    expect([now().view, now().plansAtKey]).toEqual(["plans", false]);
  });

  it.each([
    ["openPlans", "plan"],
    ["openKeyEntry", "plan"],
    ["openPrivacy", "app"],
  ] as const)("goes back to its group in Settings after %s there", (opens, group) => {
    const { now, go } = start();
    go((v) => v.openSettings());
    go((v) => v[opens]());
    go((v) => v.back());
    expect([now().view, now().settingsGroup]).toEqual(["settings", group]);
  });

  it("opens Settings at the group asked for, and at its top otherwise", () => {
    const { now, go } = start();
    go((v) => v.openBrowserSettings());
    expect(now().settingsGroup).toBe("logins");
    go((v) => v.openSettings());
    expect(now().settingsGroup).toBeUndefined();
  });
});
