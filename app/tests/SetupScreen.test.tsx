import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import { failureMessage } from "../src/job/failures";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** What `model_status` answers next. */
let status = { installed: false, downloadBytes: 1_625_000_000, totalBytes: 1_625_000_000, freeBytes: 50_000_000_000 };
let finish: (value?: unknown) => void;
let fail: (reason: unknown) => void;

beforeEach(() => {
  status = { installed: false, downloadBytes: 1_625_000_000, totalBytes: 1_625_000_000, freeBytes: 50_000_000_000 };
  fake.handlers.clear();
  fake.handlers.set("model_status", () => status);
  fake.handlers.set(
    "install_models",
    () =>
      new Promise((resolve, reject) => {
        finish = resolve;
        fail = reject;
      }),
  );
  fake.handlers.set("cancel_job", () => undefined);
  fake.handlers.set("check_link", () => ({ kind: "unusable", problem: { kind: "notALink" } }));
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

async function startDownload() {
  render(<App />);
  await screen.findByRole("heading", { name: "The speech model is missing" });
  fireEvent.click(screen.getByRole("button", { name: "Download" }));
  await screen.findByRole("button", { name: "Pause" });
}

describe("the speech model download", () => {
  it("says the model is missing outside the first run, with its size and the free space", async () => {
    render(<App />);
    await screen.findByRole("heading", { name: "The speech model is missing" });
    const banner = screen.getByRole("alert");
    expect(banner.textContent).toBe(
      `${failureMessage({ kind: "modelMissing" }).title}The speech model is not installed yet. Download it to keep transcribing.`,
    );
    const sizes = screen.getByRole("region", { name: "Speech model" });
    expect(sizes.textContent).toContain("Not downloaded");
    expect(sizes.textContent).toContain("Download size1.6 GB");
    expect(sizes.textContent).toContain("Free disk space50 GB");
    expect(sizes.textContent).toContain("English, French, German, Italian");
    // Not part of the first run here, so no step count and no Back.
    expect(screen.queryByText(/Step \d of/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("leaves out the free space when the system does not say", async () => {
    status = { ...status, freeBytes: null as unknown as number };
    render(<App />);
    await screen.findByText("Download size");
    expect(screen.queryByText("Free disk space")).toBeNull();
  });

  it("shows progress and the time left, then Installed and Continue to the main screen", async () => {
    await startDownload();
    expect(screen.getByText(/stays awake/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(true);
    act(() => fake.sendProgress({ done: 812_500_000, total: 1_625_000_000, minutesLeft: 3 }));
    expect(screen.getByRole("progressbar", { name: "Speech model" }).getAttribute("aria-valuenow")).toBe("50");
    expect(screen.getByText("813 MB of 1.6 GB")).toBeTruthy();
    expect(screen.getByText("About 3 min left")).toBeTruthy();
    act(() => fake.sendProgress({ done: 1_625_000_000, total: 1_625_000_000, minutesLeft: null }));
    // The download resolves to Rust's new status, which the window shows as it is.
    await act(async () => finish({ installed: true, downloadBytes: 0, totalBytes: 1_624_000_000, freeBytes: null }));
    expect(screen.getByText("Installed")).toBeTruthy();
    expect(screen.getByText("1.6 GB of 1.6 GB")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByLabelText("Lecture link");
  });

  it("pauses, then resumes where it stopped", async () => {
    await startDownload();
    act(() => fake.sendProgress({ done: 100_000_000, total: 1_625_000_000, minutesLeft: null }));
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(invoke).toHaveBeenCalledWith("cancel_job");
    await act(async () => fail({ kind: "cancelled" }));
    expect(screen.getByText("Paused. Lectern continues where it stopped.")).toBeTruthy();
    expect(screen.getByText("6%")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Resume download" }));
    await screen.findByRole("button", { name: "Pause" });
    expect(invoke.mock.calls.filter(([c]) => c === "install_models")).toHaveLength(2);
  });

  it("asks before quitting during the download, saying what is kept", async () => {
    fake.handlers.set("watch_quit", () => undefined);
    fake.handlers.set("quit_app", () => undefined);
    await startDownload();
    act(() => fake.sendQuitRequest());
    expect(screen.getByRole("alertdialog", { name: "Stop the download and quit?" })).toBeTruthy();
    expect(screen.getByText(/What was downloaded is kept/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Quit" }));
    expect(invoke).toHaveBeenCalledWith("quit_app");
  });

  it("says why a download failed, where it stopped, and offers Retry", async () => {
    await startDownload();
    act(() => fake.sendProgress({ done: 630_000_000, total: 1_625_000_000, minutesLeft: null }));
    await act(async () => fail({ kind: "modelDownloadFailed", detail: "the connection timed out" }));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("The speech model could not be downloaded");
    expect(alert.className).toContain("banner-warn");
    expect(alert.textContent).toContain(
      "Check your internet connection, then retry. What happened: the connection timed out.",
    );
    expect(screen.getByText("Stopped at 630 MB of 1.6 GB")).toBeTruthy();
    expect(screen.getByText("39%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByRole("button", { name: "Pause" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the download again when a job finds the model missing", async () => {
    status = { installed: true, downloadBytes: 0, totalBytes: 1_624_000_000, freeBytes: null as unknown as number };
    fake.handlers.set("check_link", () => ({
      kind: "usable",
      host: "a.ch",
      browser: "Dia",
      unreadable: [],
      needsAccess: [],
    }));
    fake.handlers.set("start_job", () => Promise.reject({ kind: "modelMissing" }));
    render(<App />);
    fireEvent.change(await screen.findByLabelText("Lecture link"), { target: { value: "https://a.ch/play/1" } });
    fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Transcribe" }));
    fireEvent.click(screen.getByRole("button", { name: "It is allowed" }));
    const missing = await screen.findByRole("alert");
    expect(missing.textContent).toContain("Go back to the start to download it.");
    // Not retried, but fixable in the app (download the model), so a warning.
    expect(missing.className).toContain("banner-warn");
    status = { installed: false, downloadBytes: 1_625_000_000, totalBytes: 1_625_000_000, freeBytes: null as unknown as number };
    fireEvent.click(screen.getByRole("button", { name: "Back to start" }));
    await screen.findByRole("heading", { name: "The speech model is missing" });
  });

  it("says how much space the download needs and how much there is", async () => {
    await startDownload();
    await act(async () => fail({ kind: "notEnoughSpace", neededBytes: 1_881_000_000, freeBytes: 900_000_000 }));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Not enough free disk space");
    expect(alert.textContent).toContain("Lectern needs 1.9 GB free and found 900 MB. Free some space, then retry.");
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("shows the main screen when the check cannot run (outside the app)", async () => {
    fake.handlers.set("model_status", () => {
      throw new Error("no app");
    });
    render(<App />);
    await screen.findByLabelText("Lecture link");
  });
});
