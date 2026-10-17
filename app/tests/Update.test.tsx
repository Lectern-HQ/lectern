import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UpdateBanner } from "../src/components/UpdateBanner";
import { useUpdate } from "../src/hooks/useUpdate";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** The banner with updates from the fake Rust side, as the main screen shows it. */
function Area() {
  return <UpdateBanner updates={useUpdate()} />;
}

let failInstall: (reason: unknown) => void;

beforeEach(() => {
  fake.handlers.clear();
  fake.handlers.set("check_update", () => ({ kind: "available", version: "0.2.0" }));
  fake.handlers.set(
    "install_update",
    () =>
      new Promise((_, reject) => {
        failInstall = reject;
      }),
  );
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

describe("the update banner", () => {
  it("offers a published version, installs it with its progress, and says why it failed", async () => {
    render(<Area />);
    expect(await screen.findByText("Lectern 0.2.0 is available")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Install and restart" }));
    expect(invoke).toHaveBeenCalledWith("install_update", expect.anything());
    act(() => fake.sendProgress({ done: 12e6, total: 40e6 }));
    expect(screen.getByText("12 MB of 40 MB")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Update" })).toBeTruthy();
    await act(async () => failInstall({ kind: "other", detail: "the update could not be installed: signature" }));
    expect(screen.getByText(/the update could not be installed: signature/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Install and restart" })).toBeTruthy();
  });

  it("shows nothing when updates are not set up, the app is up to date, or the check failed", async () => {
    const answers = [() => ({ kind: "notSetUp" }), () => ({ kind: "upToDate" }), () => Promise.reject("offline")];
    for (const answer of answers) {
      fake.handlers.set("check_update", answer);
      const { container, unmount } = render(<Area />);
      await act(async () => undefined);
      expect(container.textContent).toBe("");
      unmount();
    }
  });
});
