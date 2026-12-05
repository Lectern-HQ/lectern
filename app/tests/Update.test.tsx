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
  it("offers a published version, installs it with its progress, and offers Retry when it failed", async () => {
    render(<Area />);
    expect(await screen.findByText("Lectern 0.2.0 is available")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Install and restart" }));
    expect(invoke).toHaveBeenCalledWith("install_update", expect.anything());
    act(() => fake.sendProgress({ done: 12e6, total: 40e6, minutesLeft: null }));
    expect(screen.getByText("Downloading Lectern 0.2.0")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Update download" }).getAttribute("aria-valuenow")).toBe("30");
    await act(async () => failInstall({ kind: "updateFailed", problem: "offline" }));
    expect(screen.getByRole("alert").textContent).toContain("Lectern 0.2.0 could not be installed");
    expect(screen.getByText(/Check your internet connection.*Lectern keeps working with the version you have\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download from lecternstudy.com" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(invoke).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("progressbar", { name: "Update download" }).getAttribute("aria-valuenow")).toBe("0");
  });

  it("says a copy that cannot check the update cannot update itself, and opens the download page", async () => {
    fake.handlers.set("open_plan_page", () => undefined);
    render(<Area />);
    fireEvent.click(await screen.findByRole("button", { name: "Install and restart" }));
    await act(async () => failInstall({ kind: "updateFailed", problem: "cannotVerify" }));
    expect(screen.getByText(/This copy of Lectern cannot update itself\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Download from lecternstudy.com" }));
    expect(invoke).toHaveBeenCalledWith("open_plan_page", { page: "download" });
  });

  it("words a failure that is not the update's own as another problem", async () => {
    render(<Area />);
    fireEvent.click(await screen.findByRole("button", { name: "Install and restart" }));
    await act(async () => failInstall({ kind: "other", detail: "another job is running" }));
    expect(screen.getByText(/Something went wrong\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("stops the download with Cancel and offers the version again, with no failure", async () => {
    fake.handlers.set("cancel_job", () => failInstall({ kind: "cancelled" }));
    render(<Area />);
    fireEvent.click(await screen.findByRole("button", { name: "Install and restart" }));
    act(() => fake.sendProgress({ done: 12e6, total: 40e6, minutesLeft: null }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    expect(invoke).toHaveBeenCalledWith("cancel_job");
    expect(screen.getByText("Lectern 0.2.0 is available")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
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
