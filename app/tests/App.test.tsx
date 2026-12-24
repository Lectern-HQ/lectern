import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import { HISTORY_ROWS, LINK, MODELS_INSTALLED, TRANSCRIPT, USABLE_LINK } from "./answers";
import { answerQueue, list } from "./fakeQueue";
import { calls, fake, invoke } from "./fakeTauri";
import { viewAt } from "./jobViews";
import { allow, goHome, pasteLink, pressTranscribe } from "./navigate";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** The link as the page shows it. */
const SHOWN = "mediaserver.unige.ch/play/311754";

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fake.handlers.clear();
  answerQueue();
  fake.handlers.set("check_link", () => USABLE_LINK);
  fake.handlers.set("history_rows", () => HISTORY_ROWS);
  fake.handlers.set("unread_folders", () => []);
  fake.handlers.set("model_status", () => MODELS_INSTALLED);
  fake.handlers.set("watch_quit", () => undefined);
  fake.handlers.set("quit_app", () => undefined);
  fake.handlers.set("open_history", () => TRANSCRIPT);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  invoke.mockClear();
});

/** Opens the app and starts one lecture, whose link holds a token. */
async function startTranscribing() {
  render(<App />);
  await pasteLink(`${LINK}?token=SECRET`);
  fireEvent.change(screen.getByLabelText("Spoken language"), { target: { value: "fr" } });
  allow();
  pressTranscribe();
  await screen.findByRole("button", { name: "Stop" });
}

/** Sends the running lecture's job. */
const send = (...at: Parameters<typeof viewAt>) => act(() => list.sendJob(viewAt(...at)));

describe("transcribing a lecture", () => {
  it("adds it with its language and the teacher's word, starts it, and never shows its token", async () => {
    await startTranscribing();
    expect(calls("add_to_queue")).toEqual([{ link: `${LINK}?token=SECRET`, language: "fr", teacherAllows: true }]);
    expect(calls("start_queue")).toHaveLength(1);
    expect(screen.getByText(SHOWN)).toBeTruthy();
    expect(document.body.innerHTML).not.toContain("SECRET");
  });

  it("adds it once however often the button is pressed", async () => {
    let added = () => {};
    fake.handlers.set("add_to_queue", () => new Promise<void>((resolve) => (added = resolve)));
    render(<App />);
    await pasteLink();
    allow();
    pressTranscribe();
    pressTranscribe();
    expect(calls("add_to_queue")).toHaveLength(1);
    await act(async () => added());
  });

  it("keeps the link and says why when the list refused it", async () => {
    fake.handlers.set("add_to_queue", () => Promise.reject("the list could not be saved: the disk is full"));
    render(<App />);
    await pasteLink();
    allow();
    pressTranscribe();
    expect((await screen.findByRole("alert")).textContent).toBe("The list could not be saved: the disk is full.");
    expect((screen.getByLabelText("Lecture link") as HTMLInputElement).value).toBe(LINK);
    expect(calls("start_queue")).toEqual([]);
  });

  it("fills the bar with how much is done, and names each step", async () => {
    await startTranscribing();
    const bar = () => screen.getByRole("progressbar").getAttribute("value");
    send("download", { kind: "progress", done: 212e6, total: 466e6 });
    expect(screen.getByRole("heading", { level: 1, name: "Your lecture" })).toBeTruthy();
    expect(bar()).toBe("9");
    expect(
      screen.getByText("Downloading, 212 MB of 466 MB. Your computer stays awake, and you can keep using it."),
    ).toBeTruthy();
    send("transcribe", { kind: "progress", done: 0.27, total: 1, minutesLeft: 6 });
    expect(screen.getByRole("heading", { level: 1, name: "Macroeconomics II, week 12" })).toBeTruthy();
    expect(screen.getByText("42%, about 6 min left")).toBeTruthy();
    expect(bar()).toBe("42");
  });

  it("tells a screen reader each new step, never a measure", async () => {
    await startTranscribing();
    const said = () => screen.getAllByRole("status").map((status) => status.textContent);
    send("download", { kind: "progress", done: 212e6, total: 466e6 });
    const step = "Downloading. Your computer stays awake, and you can keep using it.";
    expect(said()).toContain(step);
    send("download", { kind: "progress", done: 300e6, total: 466e6 });
    expect(said()).toContain(step);
    expect(said().join()).not.toMatch(/MB|%/);
  });

  it("moves the focus to the lecture, as the button that started it is gone", async () => {
    render(<App />);
    await pasteLink();
    allow();
    screen.getByRole("button", { name: "Transcribe" }).focus();
    pressTranscribe();
    await screen.findByRole("button", { name: "Stop" });
    await waitFor(() => expect(document.activeElement?.className).toBe("home-status"));
  });
});

describe("a transcript that is ready", () => {
  it("says where it is and what did not work, reads it, and then leaves the page", async () => {
    await startTranscribing();
    const warnings = ["the recording could not be kept: the disk is full"];
    act(() => list.finish({ title: "Macroeconomics II", historyId: 7, warnings }));
    expect(screen.getByRole("heading", { level: 1, name: "Macroeconomics II" })).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByText("Your transcript is ready")).toBeTruthy();
    expect(screen.getByText("Saved in Documents/Lectern as text and subtitles.")).toBeTruthy();
    expect(screen.getByText("The recording could not be kept: the disk is full.").getAttribute("role")).toBe("alert");
    expect(screen.queryByLabelText(/lecture link/i)).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Read it" })));
    expect(calls("open_history")).toEqual([{ id: 7 }]);
    expect(screen.getByRole("button", { name: "Save a copy" })).toBeTruthy();
    goHome();
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
  });

  it("stays, with the reason, when it cannot be read back", async () => {
    fake.handlers.set("open_history", () => Promise.reject("the file is gone"));
    await startTranscribing();
    act(() => list.finish());
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Read it" })));
    expect(screen.getByText("The file is gone.")).toBeTruthy();
    expect(screen.getByText("Your transcript is ready")).toBeTruthy();
  });

  it("leaves for another lecture, with the focus in the link field", async () => {
    await startTranscribing();
    act(() => list.finish());
    fireEvent.click(screen.getByRole("button", { name: "Transcribe another" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Lecture link")));
    expect(calls("clear_queue")).toHaveLength(1);
  });
});

describe("stopping the one lecture", () => {
  it("asks first, then can start again, though the link is no longer saved", async () => {
    await startTranscribing();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    const dialog = screen.getByRole("alertdialog", { name: "Stop this transcription?" });
    expect(within(dialog).getByText("Lectern will stop now and delete the files it made so far.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep going" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(calls("stop_lecture")).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop and discard" }));
    expect(calls("stop_lecture")).toEqual([{ id: 1 }]);
    // Stopping the whole list would keep the link for the next time the app opens.
    expect(calls("cancel_job")).toEqual([]);
    expect(screen.getByRole("heading", { name: "Transcription cancelled" })).toBeTruthy();
    expect(screen.getByText("You stopped it. The files Lectern made were deleted.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start again" }));
    expect(await screen.findByRole("button", { name: "Stop" })).toBeTruthy();
    const [first, again] = calls("add_to_queue");
    expect(again).toEqual(first);
    await waitFor(() => expect(calls("remove_from_queue")).toEqual([{ id: 1 }]));
  });

  it("closes the question when the lecture ends meanwhile", async () => {
    await startTranscribing();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    act(() => list.finish());
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("quitting", () => {
  it("asks while a lecture runs, says that its link is kept, and keeps going by default", async () => {
    await startTranscribing();
    act(() => fake.sendQuitRequest());
    const dialog = screen.getByRole("alertdialog", { name: "Stop the transcription and quit?" });
    expect(within(dialog).getByText(/delete the files it made so far\. It keeps the link/)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep going" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep going" }));
    expect(calls("quit_app")).toEqual([]);
    act(() => fake.sendQuitRequest());
    fireEvent.click(screen.getByRole("button", { name: "Quit" }));
    expect(calls("quit_app")).toHaveLength(1);
  });

  it("does not ask when the work ended before the question", async () => {
    render(<App />);
    await screen.findByLabelText("Lecture link");
    act(() => fake.sendQuitRequest());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(calls("quit_app")).toHaveLength(1);
  });
});
