import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import { MODELS_BEGUN, MODELS_INSTALLED, MODELS_MISSING, NOT_A_LINK } from "./answers";
import { calls, fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** What `model_status` answers next. */
let status = MODELS_MISSING;
let finish: (value?: unknown) => void;
let fail: (reason: unknown) => void;

beforeEach(() => {
  status = MODELS_MISSING;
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
  fake.handlers.set("check_link", () => NOT_A_LINK);
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** Opens the app with the model missing and starts the download. */
async function startDownload() {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Download, 1.6 GB" }));
  await screen.findByRole("button", { name: "Pause" });
}

/** Ends the download as Rust does: `left` is what is on the disk then. */
async function stop(reason: unknown, left = MODELS_BEGUN) {
  status = left;
  await act(async () => fail(reason));
}

/** What the bar says is done, in percent. */
const percent = () => screen.getByRole("progressbar", { name: "Getting Lectern ready" }).getAttribute("aria-valuenow");

describe("the speech model download", () => {
  it("says the model is missing to someone who is not new, and starts nothing by itself", async () => {
    render(<App />);
    expect(await screen.findByRole("heading", { name: "The speech model is missing" })).toBeTruthy();
    expect(screen.getByText("Lectern needs it to transcribe. It stays on your computer.")).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(calls("install_models")).toEqual([]);
  });

  it("shows how far it is and the time left, then the home page", async () => {
    await startDownload();
    act(() => fake.sendProgress({ done: 640_000_000, total: 1_625_000_000, minutesLeft: 4 }));
    expect(percent()).toBe("39");
    expect(screen.getByText("640 MB of 1.6 GB, about 4 min left")).toBeTruthy();
    expect(
      screen.getByText(
        "This is the speech model. It downloads once and stays on your computer, which stays awake until it is done.",
      ),
    ).toBeTruthy();
    act(() => fake.sendProgress({ done: 1_625_000_000, total: 1_625_000_000, minutesLeft: null }));
    expect(screen.queryByLabelText("Lecture link")).toBeNull();
    await act(async () => finish(MODELS_INSTALLED));
    await screen.findByLabelText("Lecture link");
  });

  it("stays when Rust says the models are still not installed", async () => {
    await startDownload();
    await act(async () => finish(MODELS_MISSING));
    expect(screen.getByRole("heading", { name: "The speech model is missing" })).toBeTruthy();
  });

  it("pauses, then resumes where it stopped, the keyboard staying on the button", async () => {
    await startDownload();
    act(() => fake.sendProgress({ done: 700_000_000, total: 1_625_000_000, minutesLeft: 3 }));
    const button = screen.getByRole("button", { name: "Pause" });
    button.focus();
    fireEvent.click(button);
    expect(invoke).toHaveBeenCalledWith("cancel_job");
    await stop({ kind: "cancelled" });
    expect(screen.getByText("Paused at 640 MB of 1.6 GB")).toBeTruthy();
    expect(screen.getByText("Lectern goes on where it stopped.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Resume" }));
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(screen.getByText("640 MB of 1.6 GB")).toBeTruthy();
    expect(calls("install_models")).toHaveLength(2);
  });

  it("is paused at nothing when it stops before the first byte", async () => {
    await startDownload();
    await stop({ kind: "cancelled" }, MODELS_MISSING);
    expect(screen.getByText("Paused at 0 kB of 1.6 GB")).toBeTruthy();
  });

  it("is paused, not begun again, when Lectern opens on a download that was interrupted", async () => {
    status = MODELS_BEGUN;
    render(<App />);
    expect(await screen.findByText("Paused at 640 MB of 1.6 GB")).toBeTruthy();
    expect(percent()).toBe("39");
    expect(calls("install_models")).toEqual([]);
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

  it("says why it failed and where it stopped, and tries again", async () => {
    await startDownload();
    act(() => fake.sendProgress({ done: 640_000_000, total: 1_625_000_000, minutesLeft: null }));
    await stop({ kind: "modelDownloadFailed", detail: "the connection timed out" });
    expect(screen.getByRole("heading", { name: "The speech model could not be downloaded" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Stopped at 640 MB of 1.6 GB. Check your internet connection. What happened: the connection timed out. Lectern goes on where it stopped.",
    );
    expect(screen.queryByRole("progressbar")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("button", { name: "Pause" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not claim to go on when a damaged download was deleted", async () => {
    await startDownload();
    act(() => fake.sendProgress({ done: 1_625_000_000, total: 1_625_000_000, minutesLeft: null }));
    await stop({ kind: "modelDownloadFailed", detail: "the downloaded file was damaged" }, MODELS_MISSING);
    expect(screen.getByRole("alert").textContent).toContain("What happened: the downloaded file was damaged.");
    expect(screen.queryByText(/Stopped at|goes on where/)).toBeNull();
  });

  it("keeps the last progress when Rust cannot say what is left", async () => {
    await startDownload();
    act(() => fake.sendProgress({ done: 500_000_000, total: 1_625_000_000, minutesLeft: null }));
    fake.handlers.set("model_status", () => Promise.reject(new Error("disk")));
    await stop({ kind: "diskFull" });
    expect(screen.getByRole("heading", { name: "Your disk is full" })).toBeTruthy();
    expect(screen.getByText(/^Stopped at 500 MB of 1\.6 GB\. Free some space/)).toBeTruthy();
  });

  it("speaks of the download, not of a transcription, for any other failure", async () => {
    await startDownload();
    await stop("a job is already running", MODELS_MISSING);
    expect(screen.getByRole("heading", { name: "The speech model could not be downloaded" })).toBeTruthy();
    expect(screen.getByText(/What happened: a job is already running\./)).toBeTruthy();
  });

  it("says how much space the model needs and how much there is", async () => {
    await startDownload();
    await stop({ kind: "notEnoughSpace", neededBytes: 1_881_000_000, freeBytes: 1_100_000_000 }, MODELS_MISSING);
    expect(screen.getByRole("heading", { name: "Not enough free disk space" })).toBeTruthy();
    expect(
      screen.getByText("The speech model needs 1.9 GB free, and Lectern found 1.1 GB. Free some space, then try again."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("shows the download again when a job finds the model gone, also after a download in this session", async () => {
    fake.handlers.set("check_link", () => ({
      kind: "usable",
      host: "a.ch",
      browser: "Dia",
      unreadable: [],
      needsAccess: [],
    }));
    fake.handlers.set("start_job", () => Promise.reject({ kind: "modelMissing" }));
    await startDownload();
    act(() => fake.sendProgress({ done: 1_625_000_000, total: 1_625_000_000, minutesLeft: null }));
    status = MODELS_INSTALLED;
    await act(async () => finish(status));
    fireEvent.change(await screen.findByLabelText("Lecture link"), { target: { value: "https://a.ch/play/1" } });
    fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Transcribe" }));
    fireEvent.click(screen.getByRole("button", { name: "It is allowed" }));
    const missing = await screen.findByRole("alert");
    expect(missing.textContent).toContain("Download it again to keep transcribing.");
    status = MODELS_MISSING;
    fireEvent.click(screen.getByRole("button", { name: "Back to start" }));
    await screen.findByRole("heading", { name: "The speech model is missing" });
  });

  it("shows the main screen when the check cannot run (outside the app)", async () => {
    fake.handlers.set("model_status", () => {
      throw new Error("no app");
    });
    render(<App />);
    await screen.findByLabelText("Lecture link");
  });
});
