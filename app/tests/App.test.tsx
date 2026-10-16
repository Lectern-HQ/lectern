import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { JobEvent } from "../src/job/events";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

const LINK = "https://mediaserver.unige.ch/play/311754";

let finishJob: (value: unknown) => void;
let failJob: (reason: unknown) => void;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fake.handlers.clear();
  fake.handlers.set("check_link", () => ({ kind: "usable", host: "mediaserver.unige.ch", browser: "Dia", unreadable: [], needsAccess: [] }));
  fake.handlers.set(
    "start_job",
    () =>
      new Promise((resolve, reject) => {
        finishJob = resolve;
        failJob = reject;
      }),
  );
  fake.handlers.set("cancel_job", () => undefined);
  fake.handlers.set("model_status", () => ({ installed: true, downloadBytes: 0, freeBytes: null }));
  fake.handlers.set("watch_quit", () => undefined);
  fake.handlers.set("quit_app", () => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  invoke.mockClear();
});

function send(events: JobEvent[]) {
  act(() => events.forEach((e) => fake.sendEvent(e)));
}

async function startTranscribing() {
  render(<App />);
  fireEvent.change(await screen.findByLabelText("Lecture link"), { target: { value: LINK } });
  fireEvent.change(screen.getByLabelText("Transcript language"), { target: { value: "fr" } });
  fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Transcribe" }));
  fireEvent.click(screen.getByRole("button", { name: "It is allowed" }));
  await screen.findByRole("heading", { name: "Transcribing your lecture" });
}

describe("transcribing a lecture", () => {
  it("starts the job with the link and language, then shows each step", async () => {
    await startTranscribing();
    expect(invoke).toHaveBeenCalledWith("start_job", expect.objectContaining({ link: LINK, language: "fr" }));

    send([
      { kind: "stepDone", step: "login" },
      { kind: "progress", step: "download", done: 233e6, total: 466e6 },
    ]);
    expect(screen.getByText("233 MB of 466 MB")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Downloading" }).getAttribute("aria-valuenow")).toBe("50");
    expect(screen.getByText(/stays awake/)).toBeTruthy();
  });

  it("shows where the transcript was saved when the job is done", async () => {
    await startTranscribing();
    send(
      (["login", "download", "audio", "silence", "transcribe", "save"] as const).map((step) => ({
        kind: "stepDone" as const,
        step,
      })),
    );
    await act(async () =>
      finishJob({
        title: "Politics of International Economic Relations (1)",
        language: "en",
        silences: [],
        segments: [],
        files: {
          txt: "/Users/luca/Documents/Lectern Transcripts/2026-10-14 Politics.txt",
          srt: "x.srt",
          vtt: "x.vtt",
          json: "x.json",
        },
        folder: "~/Documents/Lectern Transcripts",
      }),
    );
    expect(screen.getByRole("heading", { name: "Your transcript is ready" })).toBeTruthy();
    expect(screen.getByText(/2026-10-14 Politics\.txt/)).toBeTruthy();
    expect(screen.getByText(/~\/Documents\/Lectern Transcripts/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Transcribe another lecture" }));
    expect(screen.getByLabelText("Lecture link")).toBeTruthy();
  });

  it("shows why a step failed and what to do, and retries the same job", async () => {
    await startTranscribing();
    send([{ kind: "stepDone", step: "login" }]);
    await act(async () => failJob({ kind: "sessionExpired", browser: "Dia" }));
    expect(screen.getByRole("heading", { name: "The transcription stopped" })).toBeTruthy();
    expect(screen.getByText("Your login has expired")).toBeTruthy();
    expect(screen.getByText(/^Open any lecture in Dia, then retry\./)).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();

    invoke.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(invoke).toHaveBeenCalledWith("start_job", expect.objectContaining({ link: LINK, language: "fr" }));
    await screen.findByRole("heading", { name: "Transcribing your lecture" });
  });

  it("offers no Retry when trying again cannot help", async () => {
    await startTranscribing();
    await act(async () => failJob({ kind: "protectedStream" }));
    expect(screen.getByText("This recording is protected")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to start" }));
    expect(screen.getByLabelText("Lecture link")).toBeTruthy();
  });

  it("shows a plain message from the Rust side as a sentence", async () => {
    await startTranscribing();
    await act(async () => failJob("a job is already running"));
    expect(screen.getByText("A job is already running.")).toBeTruthy();
  });

  it("asks before cancelling, and stops the job when confirmed", async () => {
    await startTranscribing();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("alertdialog", { name: "Stop this transcription?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep going" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop and discard" }));
    expect(invoke).toHaveBeenCalledWith("cancel_job");
    await act(async () => failJob({ kind: "cancelled" }));
    expect(screen.getByRole("heading", { name: "Transcription cancelled" })).toBeTruthy();
    expect(screen.getByText("Stopped")).toBeTruthy();
  });

  it("reports an unexpected error without a message plainly", async () => {
    await startTranscribing();
    await act(async () => failJob({}));
    expect(screen.getByText("Something went wrong.")).toBeTruthy();
  });

  it("asks before quitting while a transcription runs, and keeps going by default", async () => {
    await startTranscribing();
    act(() => fake.sendQuitRequest());
    const dialog = screen.getByRole("alertdialog", { name: "Stop the transcription and quit?" });
    expect(within(dialog).getByText(/will stop now and delete the files it made so far/)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep going" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep going" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(invoke).not.toHaveBeenCalledWith("quit_app");
    act(() => fake.sendQuitRequest());
    fireEvent.click(screen.getByRole("button", { name: "Quit" }));
    expect(invoke).toHaveBeenCalledWith("quit_app");
  });

  it("quits without asking when the work ended before the question", async () => {
    render(<App />);
    await screen.findByLabelText("Lecture link");
    act(() => fake.sendQuitRequest());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(invoke).toHaveBeenCalledWith("quit_app");
  });
});
