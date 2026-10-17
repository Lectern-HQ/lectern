import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { HistoryRow, Transcript } from "../src/api/tauri";
import { useHistory } from "../src/hooks/useHistory";
import { HistoryScreen } from "../src/screens/HistoryScreen";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

const ROWS: HistoryRow[] = [
  { id: 2, title: "Macroeconomics II, Lecture 7", language: "en", date: "2026-10-13", duration: 6300 },
  { id: 1, title: "Droit des obligations, cours 5", language: "fr", date: "2026-10-02", duration: 7320 },
];

/** The transcript Rust sends back for a row. */
function opened(id: number): Transcript {
  const row = ROWS.find((r) => r.id === id)!;
  return {
    title: row.title,
    language: row.language,
    silences: [],
    segments: [],
    fileName: `${row.date} ${row.title}.txt`,
    media: null,
    passages: [{ kind: "paragraph", start: 0, clock: "0:00:00", text: "Bonjour." }],
    text: `[0:00:00] ${row.title}\n`,
    date: row.date,
    duration: row.duration,
    folder: "~/Documents/Lectern Transcripts",
    historyError: null,
  };
}

const writeText = vi.fn(async () => undefined);
const onTranscribe = vi.fn();

/** The screen with History from the fake Rust side, as the app shows it. */
function Area() {
  return <HistoryScreen history={useHistory()} onTranscribe={onTranscribe} />;
}

beforeEach(() => {
  fake.handlers.clear();
  fake.handlers.set("history_rows", () => ROWS);
  fake.handlers.set("open_history", (args) => opened(args.id as number));
  fake.handlers.set("delete_history", (args) => ROWS.filter((r) => r.id !== args.id));
  fake.handlers.set("export_transcript", () => "~/Desktop/a.srt");
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
  writeText.mockClear();
  onTranscribe.mockClear();
});

/** The row of `title`. */
const row = (title: string) => screen.getByRole("button", { name: title }).closest("li")!;

describe("the History screen", () => {
  it("lists past transcripts with their date, language and length", async () => {
    render(<Area />);
    await screen.findByRole("button", { name: "Macroeconomics II, Lecture 7" });
    const first = within(row("Macroeconomics II, Lecture 7"));
    expect(first.getByText("13 Oct 2026")).toBeTruthy();
    expect(first.getByText("EN")).toBeTruthy();
    expect(first.getByText("1h 45min")).toBeTruthy();
    expect(within(row("Droit des obligations, cours 5")).getByText("FR")).toBeTruthy();
  });

  it("finds a transcript by its title and says when none matches", async () => {
    render(<Area />);
    const search = await screen.findByLabelText("Search transcripts");
    fireEvent.change(search, { target: { value: "droit" } });
    expect(screen.queryByRole("button", { name: "Macroeconomics II, Lecture 7" })).toBeNull();
    expect(screen.getByRole("button", { name: "Droit des obligations, cours 5" })).toBeTruthy();
    fireEvent.change(search, { target: { value: "physics" } });
    expect(screen.getByText("No transcript matches.")).toBeTruthy();
  });

  it("opens a transcript from Rust and goes back to the list", async () => {
    render(<Area />);
    fireEvent.click(await screen.findByRole("button", { name: "Open Droit des obligations, cours 5" }));
    expect(await screen.findByRole("heading", { name: "Droit des obligations, cours 5" })).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("open_history", { id: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("heading", { name: "History" })).toBeTruthy();
  });

  it("copies a row's text and exports it after Rust opened it", async () => {
    render(<Area />);
    fireEvent.click(await screen.findByRole("button", { name: "Copy Macroeconomics II, Lecture 7" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("[0:00:00] Macroeconomics II, Lecture 7\n"));
    expect(await screen.findByText("Copied the whole transcript.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Export Macroeconomics II, Lecture 7" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /\.srt/ }));
    expect(await screen.findByText("Exported to ~/Desktop/a.srt.")).toBeTruthy();
    const calls = invoke.mock.calls.map(([command]) => command);
    expect(calls.slice(-2)).toEqual(["open_history", "export_transcript"]);
  });

  it("deletes only after asking, and shows the rows Rust says are left", async () => {
    render(<Area />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Macroeconomics II, Lecture 7" }));
    expect(screen.getByRole("alertdialog", { name: "Delete this transcript?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(invoke).not.toHaveBeenCalledWith("delete_history", expect.anything());

    fireEvent.click(screen.getByRole("button", { name: "Delete Macroeconomics II, Lecture 7" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Macroeconomics II, Lecture 7" })).toBeNull());
    expect(invoke).toHaveBeenCalledWith("delete_history", { id: 2 });
  });

  it("says why Rust could not open or delete a transcript", async () => {
    fake.handlers.set("open_history", () => Promise.reject("this transcript's files could not be read: gone"));
    fake.handlers.set("delete_history", () => Promise.reject("the transcript's files could not be deleted: busy"));
    render(<Area />);
    fireEvent.click(await screen.findByRole("button", { name: "Macroeconomics II, Lecture 7" }));
    expect(await screen.findByText("This transcript's files could not be read: gone.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete Macroeconomics II, Lecture 7" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("The transcript's files could not be deleted: busy.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Macroeconomics II, Lecture 7" })).toBeTruthy();
  });

  it("shows the empty state, which leads to Transcribe", async () => {
    fake.handlers.set("history_rows", () => []);
    render(<Area />);
    expect(await screen.findByRole("heading", { name: "No transcripts yet" })).toBeTruthy();
    expect(screen.queryByLabelText("Search transcripts")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Transcribe a lecture" }));
    expect(onTranscribe).toHaveBeenCalled();
  });

  it("says when History could not be read", async () => {
    fake.handlers.set("history_rows", () => Promise.reject("History could not be read: bad"));
    render(<Area />);
    expect(await screen.findByText("History could not be read.")).toBeTruthy();
    await act(async () => undefined);
  });
});
