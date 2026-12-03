import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { JobView } from "../src/job/view";
import { LINK, MODELS_INSTALLED, USABLE_LINK } from "./answers";
import { fake, invoke } from "./fakeTauri";
import { doneView, viewAt } from "./jobViews";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

let finishJob: (value: unknown) => void;
let failJob: (reason: unknown) => void;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fake.handlers.clear();
  fake.handlers.set("check_link", () => USABLE_LINK);
  fake.handlers.set(
    "start_job",
    () =>
      new Promise((resolve, reject) => {
        finishJob = resolve;
        failJob = reject;
      }),
  );
  fake.handlers.set("cancel_job", () => undefined);
  fake.handlers.set("model_status", () => MODELS_INSTALLED);
  fake.handlers.set("watch_quit", () => undefined);
  fake.handlers.set("quit_app", () => undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  invoke.mockClear();
});

function send(view: JobView) {
  act(() => fake.sendState(view));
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

    send(viewAt("download", "running", { kind: "progress", done: 233e6, total: 466e6 }));
    expect(screen.getByText("233 MB of 466 MB")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Downloading" }).getAttribute("aria-valuenow")).toBe("50");
    expect(screen.getByText(/stays awake/)).toBeTruthy();
  });

  it("shows the whole job's progress, and how long is left once Rust can tell", async () => {
    await startTranscribing();
    send(viewAt("transcribe", "running", { kind: "progress", done: 0.62, total: 1 }));
    expect(screen.getByRole("progressbar", { name: "Overall progress" })).toBeTruthy();
    expect(screen.queryByText(/min left/)).toBeNull();

    send(viewAt("transcribe", "running", { kind: "progress", done: 0.62, total: 1, minutesLeft: 2 }));
    expect(screen.getByText("About 2 min left")).toBeTruthy();
  });

  it("shows where the transcript was saved when the job is done", async () => {
    await startTranscribing();
    send(doneView());
    // Rust says the job is done a moment before the transcript arrives.
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    await act(async () =>
      finishJob({
        title: "Politics of International Economic Relations (1)",
        language: "en",
        silences: [],
        segments: [],
        fileName: "2026-10-14 Politics.txt",
        media: "2026-10-14 Politics.mp4",
        passages: [],
        text: "",
        date: "2026-10-14",
        duration: 0,
        folder: "~/Documents/Lectern Transcripts",
        historyId: 1,
        historyError: "the settings could not be saved",
        warnings: ["The recording could not be kept: the disk is full", "The work folder could not be emptied: busy."],
      }),
    );
    expect(screen.getByRole("heading", { name: "Your transcript is ready" })).toBeTruthy();
    expect(screen.getByText(/History may not find it after you change the output folder: the settings could not be saved\./)).toBeTruthy();
    expect(screen.getByText(/The recording is kept as 2026-10-14 Politics\.mp4\./)).toBeTruthy();
    expect(screen.getByText(/The recording could not be kept: the disk is full\. The work folder could not be emptied: busy\.$/)).toBeTruthy();
    expect(screen.getByText(/Saved as 2026-10-14 Politics\.txt and as subtitles \(\.srt, \.vtt\)/)).toBeTruthy();
    expect(screen.getByText(/~\/Documents\/Lectern Transcripts/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open transcript" }));
    expect(screen.getByLabelText("Search in transcript")).toBeTruthy();
    expect(screen.getByText("Your transcript is ready", { selector: "span" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Transcribe another lecture" }));
    expect(screen.getByLabelText("Lecture link")).toBeTruthy();
  });

  it("shows why a step failed and what to do, and retries the same job", async () => {
    await startTranscribing();
    send(viewAt("download", "failed"));
    await act(async () => failJob({ kind: "sessionExpired", browser: "Dia" }));
    expect(screen.getByRole("heading", { name: "Transcribing your lecture" })).toBeTruthy();
    expect(screen.getByText("Login expired")).toBeTruthy();
    expect(screen.getByText("Your login has expired")).toBeTruthy();
    expect(screen.getByText(/^Open any lecture in Dia, then try again\./)).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();

    invoke.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(invoke).toHaveBeenCalledWith("start_job", expect.objectContaining({ link: LINK, language: "fr" }));
    await screen.findByRole("heading", { name: "Transcribing your lecture" });
  });

  it("goes to the Browser tab, or back with the link and the cookies.txt guide, from a failed login", async () => {
    await startTranscribing();
    send(viewAt("login", "failed"));
    await act(async () => failJob({ kind: "appBound", browser: "Google Chrome" }));
    fireEvent.click(screen.getByRole("button", { name: "Log in with a cookies.txt instead" }));
    expect((screen.getByLabelText("Lecture link") as HTMLInputElement).value).toBe(LINK);
    expect((screen.getByRole("switch", { name: /cookies\.txt/ }) as HTMLInputElement).checked).toBe(true);

    fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Transcribe" }));
    fireEvent.click(screen.getByRole("button", { name: "It is allowed" }));
    await screen.findByRole("heading", { name: "Transcribing your lecture" });
    await act(async () => failJob({ kind: "needsAccess", browser: "Safari" }));
    fireEvent.click(screen.getByRole("button", { name: "Choose another browser" }));
    expect(screen.getByRole("tab", { name: "Browser" }).getAttribute("aria-selected")).toBe("true");
  });

  it("logs in inside the app when the browser keeps its login to itself, then runs the job again", async () => {
    let loggedIn = false;
    fake.handlers.set("log_in_inside", () => loggedIn);
    await startTranscribing();
    send(viewAt("login", "failed"));
    await act(async () => failJob({ kind: "notLoggedInInside", browser: "Dia" }));
    const buttons = within(screen.getByRole("main"))
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(buttons.indexOf("Log in inside Lectern")).toBeLessThan(buttons.indexOf("Log in with a cookies.txt instead"));

    invoke.mockClear();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log in inside Lectern" })));
    expect(invoke).toHaveBeenCalledWith("log_in_inside", { link: LINK });
    expect(invoke).not.toHaveBeenCalledWith("start_job", expect.anything());

    loggedIn = true;
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log in inside Lectern" })));
    expect(invoke).toHaveBeenCalledWith("start_job", expect.objectContaining({ link: LINK, language: "fr" }));
  });

  it("on Windows, logs in inside the app from the login line, then says so with Sign out", async () => {
    let signedIn = false;
    fake.handlers.set("check_link", () => ({ ...USABLE_LINK, inside: signedIn ? "signedIn" : "offer" }));
    fake.handlers.set("log_in_inside", () => (signedIn = true));
    fake.handlers.set("sign_out_inside", () => {
      signedIn = false;
    });
    render(<App />);
    fireEvent.change(await screen.findByLabelText("Lecture link"), { target: { value: LINK } });
    expect(await screen.findByText("Log in to mediaserver.unige.ch inside Lectern")).toBeTruthy();
    expect(screen.queryByText(/Using your Dia login/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Log in inside Lectern" }));
    expect(await screen.findByText("Signed in to mediaserver.unige.ch in Lectern")).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("log_in_inside", { link: LINK });
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("Log in to mediaserver.unige.ch inside Lectern")).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("sign_out_inside");
  });

  it("on Windows, Transcribe opens the login window first and starts the job once logged in", async () => {
    let loggedIn = false;
    fake.handlers.set("check_link", () => ({ ...USABLE_LINK, inside: "offer" }));
    fake.handlers.set("log_in_inside", () => loggedIn);
    render(<App />);
    fireEvent.change(await screen.findByLabelText("Lecture link"), { target: { value: LINK } });
    await screen.findByText("Log in to mediaserver.unige.ch inside Lectern");
    const transcribe = async () => {
      fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Transcribe" }));
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "It is allowed" })));
    };
    await transcribe();
    expect(invoke).toHaveBeenCalledWith("log_in_inside", { link: LINK });
    expect(invoke).not.toHaveBeenCalledWith("start_job", expect.anything());
    loggedIn = true;
    await screen.findByText("Log in to mediaserver.unige.ch inside Lectern");
    await transcribe();
    await screen.findByRole("heading", { name: "Transcribing your lecture" });
  });

  it("keeps the offer when the login window cannot open", async () => {
    fake.handlers.set("check_link", () => ({ ...USABLE_LINK, inside: "offer" }));
    fake.handlers.set("log_in_inside", () => {
      throw new Error("offered on Windows only");
    });
    render(<App />);
    fireEvent.change(await screen.findByLabelText("Lecture link"), { target: { value: LINK } });
    await screen.findByText("Log in to mediaserver.unige.ch inside Lectern");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log in inside Lectern" })));
    expect(await screen.findByText("Log in to mediaserver.unige.ch inside Lectern")).toBeTruthy();
  });

  it("shows the cookies.txt guide when the login window cannot open", async () => {
    fake.handlers.set("log_in_inside", () => {
      throw new Error("offered on Windows only");
    });
    await startTranscribing();
    await act(async () => failJob({ kind: "insideLoginExpired" }));
    expect(screen.getByText("Your login inside Lectern has expired")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log in inside Lectern" })));
    expect((screen.getByLabelText("Lecture link") as HTMLInputElement).value).toBe(LINK);
  });

  it("opens Full Disk Access in System Settings from the failure that needs it", async () => {
    fake.handlers.set("open_full_disk_access_settings", () => undefined);
    await startTranscribing();
    await act(async () => failJob({ kind: "needsAccess", browser: "Safari" }));
    fireEvent.click(screen.getByRole("button", { name: "Open System Settings" }));
    expect(invoke).toHaveBeenCalledWith("open_full_disk_access_settings");
  });

  it("offers System Settings only when the failure is about Full Disk Access", async () => {
    await startTranscribing();
    await act(async () => failJob({ kind: "browserOpen", browser: "Safari" }));
    expect(screen.queryByRole("button", { name: "Open System Settings" })).toBeNull();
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
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(screen.getByRole("alertdialog", { name: "Stop this transcription?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep going" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop and discard" }));
    expect(invoke).toHaveBeenCalledWith("cancel_job");
    await act(async () => failJob({ kind: "cancelled" }));
    expect(screen.getByRole("heading", { name: "Transcription cancelled" })).toBeTruthy();
    send(viewAt("login", "cancelled"));
    expect(screen.getByText("Stopped")).toBeTruthy();
  });

  it.each(["the result", "the state"])("says in a banner that the user stopped the job, with no Retry, when %s comes first", async (first) => {
    await startTranscribing();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop and discard" }));
    if (first === "the state") send(viewAt("transcribe", "cancelled"));
    else await act(async () => failJob({ kind: "cancelled" }));
    const banner = screen.getByRole("status");
    expect(within(banner).getByText("Transcription cancelled")).toBeTruthy();
    expect(within(banner).getByText("You stopped the transcription.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("shows the end whichever comes first, Rust's last state or the result", async () => {
    await startTranscribing();
    await act(async () => failJob({ kind: "diskFull" }));
    send(viewAt("save", "failed"));
    expect(screen.getByText("Your disk is full")).toBeTruthy();
    expect(screen.getByText("Not enough disk space")).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back to start" })).toBeTruthy();
  });

  it("shows a failure that comes after Rust said the job was done", async () => {
    await startTranscribing();
    send(doneView());
    await act(async () => failJob("the work folder could not be emptied: busy"));
    expect(screen.getByText("The work folder could not be emptied: busy.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("ignores states from a job the user already left", async () => {
    await startTranscribing();
    const oldState = fake.sendState;
    await act(async () => failJob({ kind: "protectedStream" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to start" }));
    act(() => oldState(viewAt("save")));
    expect(screen.getByLabelText("Lecture link")).toBeTruthy();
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

describe("the sidebar", () => {
  it("leads to History and back to Transcribe", async () => {
    fake.handlers.set("history_rows", () => []);
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "History" }));
    expect(await screen.findByText("No transcripts yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "History" }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByRole("button", { name: "Transcribe" }));
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
  });
});

describe("the main screen's first visit", () => {
  it("says where the link comes from and that transcripts will appear under Recent", async () => {
    fake.handlers.set("history_rows", () => []);
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Recent" })).toBeTruthy();
    expect(screen.getByText("Your transcripts will appear here. They are saved on this computer only.")).toBeTruthy();
    expect(screen.getByText("Example: https://mediaserver.unige.ch/play/311754")).toBeTruthy();
    expect(screen.getByText(/Open the lecture in your browser, copy its address from the top bar/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "See all" })).toBeNull();
  });
});

describe("the main screen's Recent list", () => {
  const rows = [
    { id: 3, title: "Macroeconomics II, Lecture 7", language: "en", date: "2026-10-13", duration: 6300 },
    { id: 2, title: "Droit des obligations, cours 5", language: "fr", date: "2026-10-02", duration: 7320 },
    { id: 1, title: "Statistics, Lecture 4", language: "en", date: "2026-09-29", duration: 5280 },
    { id: 0, title: "Oldest lecture", language: "de", date: "2026-09-25", duration: 5580 },
  ];

  it("lists the three latest transcripts, opens one and goes back", async () => {
    fake.handlers.set("history_rows", () => rows);
    fake.handlers.set("open_history", () => ({
      title: "Droit des obligations, cours 5",
      language: "fr",
      silences: [],
      segments: [],
      fileName: "a.txt",
      media: null,
      passages: [],
      text: "",
      date: "2026-10-02",
      duration: 7320,
      folder: "~/Documents/Lectern Transcripts",
      historyId: 2,
      historyError: null,
      warnings: [],
    }));
    render(<App />);
    const recent = await screen.findByRole("region", { name: "Recent" });
    expect(within(recent).getByText("French, 2 Oct 2026, 2h 02min")).toBeTruthy();
    expect(within(recent).queryByText("Oldest lecture")).toBeNull();
    fireEvent.click(within(recent).getByRole("button", { name: /Droit des obligations/ }));
    expect(await screen.findByRole("heading", { name: "Droit des obligations, cours 5" })).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("open_history", { id: 2 });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
  });

  it("leads to History with See all, and says why a transcript could not be opened", async () => {
    fake.handlers.set("history_rows", () => rows);
    fake.handlers.set("open_history", () => Promise.reject("this transcript's files could not be read: gone"));
    render(<App />);
    const recent = await screen.findByRole("region", { name: "Recent" });
    fireEvent.click(within(recent).getByRole("button", { name: /Statistics/ }));
    expect(await screen.findByText("This transcript's files could not be read: gone.")).toBeTruthy();
    fireEvent.click(within(recent).getByRole("button", { name: "See all" }));
    expect(await screen.findByRole("heading", { name: "History" })).toBeTruthy();
  });
});
