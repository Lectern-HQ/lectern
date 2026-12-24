import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { HistoryRow } from "../src/api/tauri";
import { unreadWords } from "../src/job/lectures";
import { setPlatform } from "../src/job/platform";
import { GENERAL, GONE_FOLDER, HISTORY_ROWS, manyLectures, MODELS_INSTALLED, queued, REFUSED_FOLDER, transcriptOf } from "./answers";
import { answerQueue, list } from "./fakeQueue";
import { calls, fake, invoke } from "./fakeTauri";
import { goHome, openSettings } from "./navigate";
import { queueView } from "./queueViews";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** The titles of the two lectures. */
const [MACRO, DROIT] = HISTORY_ROWS.map((row) => row.title);

const writeText = vi.fn(async () => undefined);

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-22T10:00:00") });
  fake.handlers.clear();
  fake.handlers.set("model_status", () => MODELS_INSTALLED);
  fake.handlers.set("watch_quit", () => undefined);
  fake.handlers.set("general_settings", () => GENERAL);
  fake.handlers.set("history_rows", () => HISTORY_ROWS);
  fake.handlers.set("unread_folders", () => []);
  fake.handlers.set("open_history", (args) => transcriptOf(HISTORY_ROWS.find((r) => r.id === args.id)!));
  fake.handlers.set("delete_history", (args) => HISTORY_ROWS.filter((r) => r.id !== args.id));
  fake.handlers.set("export_transcript", () => "~/Downloads/a.srt");
  fake.handlers.set("show_transcript", () => undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  invoke.mockClear();
  writeText.mockClear();
});

/** Opens the app and waits for the list. */
async function openHome() {
  render(<App />);
  return screen.findByRole("region", { name: /^Your lectures/ });
}

/** Picks `item` in the menu of the lecture titled `title`. */
function pick(title: string, item: string) {
  const more = screen.getByRole("button", { name: `More for ${title}` });
  more.focus();
  fireEvent.click(more);
  fireEvent.click(within(screen.getByRole("menu", { name: title })).getByRole("menuitem", { name: item }));
}

describe("the lectures on the home page", () => {
  it("lists every lecture with its length and day, without months while there are few", async () => {
    const list = await openHome();
    const [first] = within(list).getAllByRole("listitem");
    expect(within(first).getByRole("button", { name: MACRO }).title).toBe(MACRO);
    expect(within(first).getByText("1h 45min")).toBeTruthy();
    expect(within(first).getByText("13 Oct")).toBeTruthy();
    expect(within(list).queryByRole("heading", { level: 3 })).toBeNull();
  });

  it("cuts a long list into months and says how many there are", async () => {
    fake.handlers.set("history_rows", () => manyLectures(52));
    const list = await openHome();
    expect(within(list).getByRole("heading", { level: 2 }).textContent).toBe("Your lectures 52");
    expect(within(list).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "December 2026",
      "November 2026",
      "October 2026",
      "September 2026",
    ]);
    expect(within(within(list).getByRole("list", { name: "December 2026" })).getByText("Today")).toBeTruthy();
  });

  it("opens a transcript through Rust and goes back", async () => {
    await openHome();
    fireEvent.click(screen.getByRole("button", { name: DROIT }));
    expect(await screen.findByRole("heading", { name: DROIT })).toBeTruthy();
    expect(calls("open_history")).toEqual([{ id: 1 }]);
    goHome();
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
  });

  it("offers everything else in the line's menu, by the lecture's id", async () => {
    await openHome();
    fireEvent.click(screen.getByRole("button", { name: `More for ${MACRO}` }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Open",
      "Copy text",
      "Save a copy as text",
      "Save a copy as subtitles",
      "Save a copy as web subtitles",
      "Show in Finder",
      "Delete",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`[0:00:00] ${MACRO}\n`));
    pick(MACRO, "Save a copy as subtitles");
    expect(await screen.findByText("Copy saved to Downloads/a.srt")).toBeTruthy();
    expect(calls("export_transcript")).toEqual([{ format: "srt", id: 2 }]);
    pick(DROIT, "Show in Finder");
    expect(calls("show_transcript")).toEqual([{ id: 1 }]);
    pick(DROIT, "Open");
    expect(await screen.findByRole("heading", { name: DROIT })).toBeTruthy();
  });

  it("deletes only after asking, then moves the focus to the heading", async () => {
    await openHome();
    pick(MACRO, "Delete");
    const dialog = screen.getByRole("alertdialog", { name: "Delete this transcript?" });
    expect(dialog.textContent).toContain(
      `The text and subtitle files of ${MACRO} are deleted from this computer. A kept recording stays.`,
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(calls("delete_history")).toEqual([]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: `More for ${MACRO}` }));

    pick(MACRO, "Delete");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: MACRO })).toBeNull());
    expect(calls("delete_history")).toEqual([{ id: 2 }]);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Your lectures" }));
  });

  it("moves the focus to what replaces the list once the last lecture is deleted", async () => {
    fake.handlers.set("delete_history", () => []);
    await openHome();
    pick(MACRO, "Delete");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: MACRO })).toBeNull());
    const focused = document.activeElement;
    expect(focused).not.toBe(document.body);
    expect(focused?.textContent).toContain("Open the lecture in your browser");
  });

  it("says why Rust could not open or delete a transcript, and keeps the line", async () => {
    fake.handlers.set("open_history", () => Promise.reject("this transcript's files could not be read: gone"));
    fake.handlers.set("delete_history", () => Promise.reject("the transcript's files could not be deleted: busy"));
    await openHome();
    fireEvent.click(screen.getByRole("button", { name: MACRO }));
    expect((await screen.findByRole("alert")).textContent).toBe("This transcript's files could not be read: gone.");
    pick(MACRO, "Delete");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("The transcript's files could not be deleted: busy."),
    );
    expect(screen.getByRole("button", { name: MACRO })).toBeTruthy();
  });
});

describe("back from a transcript", () => {
  /** Opens Droit's transcript from the list. */
  async function readDroit() {
    await openHome();
    fireEvent.click(screen.getByRole("button", { name: DROIT }));
    await screen.findByRole("heading", { name: DROIT });
  }

  it("has the focus on the lecture that was opened, and only then", async () => {
    await readDroit();
    goHome();
    const line = await screen.findByRole("button", { name: DROIT });
    expect(document.activeElement).toBe(line);
    await openSettings();
    goHome();
    await screen.findByRole("button", { name: DROIT });
    expect(document.activeElement).toBe(screen.getByLabelText("Lecture link"));
  });

  it("leaves the focus where the user put it while the lectures load", async () => {
    let send: (rows: HistoryRow[]) => void = () => undefined;
    await readDroit();
    fake.handlers.set("history_rows", () => new Promise<HistoryRow[]>((resolve) => (send = resolve)));
    goHome();
    const field = screen.getByLabelText("Lecture link");
    expect(document.activeElement).not.toBe(field);
    field.focus();
    await waitFor(() => expect(calls("history_rows")).toHaveLength(2));
    await act(async () => send(HISTORY_ROWS));
    await screen.findByRole("button", { name: DROIT });
    expect(document.activeElement).toBe(field);
  });
});

describe("the search in the lectures", () => {
  it("finds titles, says when none matches, and closes with Escape or the cross", async () => {
    await openHome();
    fireEvent.click(screen.getByRole("button", { name: "Search your lectures" }));
    const field = screen.getByRole("searchbox", { name: "Search your lectures" });
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: "droit" } });
    expect(screen.queryByRole("button", { name: MACRO })).toBeNull();
    expect(screen.getByRole("button", { name: DROIT })).toBeTruthy();
    fireEvent.change(field, { target: { value: "biology" } });
    expect(screen.getByText("No lecture is called “biology”. This searches titles, not the text inside.")).toBeTruthy();
    fireEvent.keyDown(field, { key: "Escape" });
    const magnifier = screen.getByRole("button", { name: "Search your lectures" });
    expect(document.activeElement).toBe(magnifier);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(magnifier);
    fireEvent.click(screen.getByRole("button", { name: "Close search" }));
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("lists what it finds in a long list without months, and is kept while a transcript shows", async () => {
    fake.handlers.set("history_rows", () => manyLectures(52));
    fake.handlers.set("open_history", () => transcriptOf(manyLectures(52)[0]));
    await openHome();
    fireEvent.click(screen.getByRole("button", { name: "Search your lectures" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "lecture 5" } });
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "Macroeconomics II, lecture 52" }));
    await screen.findByRole("heading", { name: "Macroeconomics II, lecture 52" });
    goHome();
    expect(((await screen.findByRole("searchbox")) as HTMLInputElement).value).toBe("lecture 5");
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
  });
});

describe("no lectures to list", () => {
  it("shows the first steps before the first lecture, only while the link is empty", async () => {
    fake.handlers.set("history_rows", () => []);
    fake.handlers.set("licence_status", () => ({ freeLeft: 3, freeTotal: 3, mayTranscribe: true, keychainUnreadable: false, plan: null, notice: null }));
    fake.handlers.set("renew_licence", fake.handlers.get("licence_status")!);
    render(<App />);
    expect(await screen.findByText("Paste it above and press Transcribe.")).toBeTruthy();
    expect(await screen.findByText("Your first 3 lectures are free. Finished transcripts will appear here.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Your lectures" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Lecture link"), { target: { value: "https://a.ch/1" } });
    expect(screen.queryByText("Paste it above and press Transcribe.")).toBeNull();
  });

  it("does not promise free lectures once one was used", async () => {
    fake.handlers.set("history_rows", () => []);
    render(<App />);
    expect(await screen.findByText("Finished transcripts will appear here.")).toBeTruthy();
  });

  it("shows where the lectures will be while they load", async () => {
    let send: (rows: HistoryRow[]) => void = () => undefined;
    fake.handlers.set("history_rows", () => new Promise<HistoryRow[]>((resolve) => (send = resolve)));
    render(<App />);
    expect(await screen.findByText("Loading your lectures…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Search your lectures" })).toBeNull();
    await waitFor(() => expect(calls("history_rows")).toHaveLength(1));
    await act(async () => send(HISTORY_ROWS));
    expect(await screen.findByRole("button", { name: MACRO })).toBeTruthy();
    expect(screen.queryByText("Loading your lectures…")).toBeNull();
  });

  it("says when they could not be read and where they are kept, and reads them on Try again", async () => {
    fake.handlers.set("history_rows", () => Promise.reject("bad"));
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Lectern could not read your list of transcripts. Check that the folder Documents/Lectern Transcripts still exists, then try again.",
    );
    fake.handlers.set("history_rows", () => HISTORY_ROWS);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: MACRO })).toBeTruthy();
  });
});

describe("a folder with transcripts that cannot be read", () => {
  it("is named instead of the first steps of a new user, and read again on Try again", async () => {
    fake.handlers.set("history_rows", () => []);
    fake.handlers.set("unread_folders", () => [GONE_FOLDER]);
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Lectern cannot find the folder Documents/Lectern Transcripts, so its transcripts are not listed. If it is on another disk, connect that disk and try again. If you moved, renamed or deleted it, choose the folder to use in Settings.",
    );
    expect(screen.getByRole("heading", { name: "Your lectures" })).toBeTruthy();
    expect(screen.queryByText("Paste it above and press Transcribe.")).toBeNull();
    expect(screen.queryByText(/Finished transcripts will appear here/)).toBeNull();
    fake.handlers.set("history_rows", () => HISTORY_ROWS);
    fake.handlers.set("unread_folders", () => []);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: MACRO })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is named above the transcripts of the other folders, also after one is deleted", async () => {
    fake.handlers.set("unread_folders", () => [REFUSED_FOLDER]);
    const lectures = await openHome();
    expect(within(lectures).getByRole("alert").textContent).toContain("Your Mac does not let Lectern read the folder");
    pick(MACRO, "Delete");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: MACRO })).toBeNull());
    expect(screen.getByRole("button", { name: DROIT })).toBeTruthy();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("is read again on Try again after a lecture was done too", async () => {
    answerQueue(queueView({ waiting: [queued(1)] }));
    fake.handlers.set("unread_folders", () => [GONE_FOLDER]);
    await openHome();
    fireEvent.click(screen.getByRole("button", { name: "Go on" }));
    await waitFor(() => expect(calls("start_queue")).toHaveLength(1));
    act(() => list.finish());
    await waitFor(() => expect(calls("unread_folders")).toHaveLength(2));
    fake.handlers.set("unread_folders", () => []);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: MACRO })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is worded for the system that refuses it", () => {
    expect(unreadWords(REFUSED_FOLDER)).toBe(
      "Your Mac does not let Lectern read the folder Documents/Lectern Transcripts, so its transcripts are not listed. Allow it in System Settings, under Privacy & Security, Files and Folders, then try again.",
    );
    setPlatform("windows");
    expect(unreadWords({ folder: "D:\\Uni", refused: true })).toBe(
      "Windows does not let Lectern read the folder D:\\Uni, so its transcripts are not listed. Allow your account to read it in the folder's Properties, under Security, then try again.",
    );
    setPlatform("macos");
  });
});
