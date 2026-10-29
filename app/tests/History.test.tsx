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
    historyId: id,
    historyError: null,
    warnings: [],
  };
}

const writeText = vi.fn(async () => undefined);

/** The screen with History from the fake Rust side, as the app shows it. */
function Area() {
  return <HistoryScreen history={useHistory()} />;
}

beforeEach(() => {
  fake.handlers.clear();
  fake.handlers.set("history_rows", () => ROWS);
  fake.handlers.set("open_history", (args) => opened(args.id as number));
  fake.handlers.set("delete_history", (args) => ROWS.filter((r) => r.id !== args.id));
  fake.handlers.set("export_transcript", () => "~/Downloads/a.srt");
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
  writeText.mockClear();
});

/** The row of `title`. */
const row = (title: string) => screen.getByRole("button", { name: title }).closest("li")!;

describe("the History screen", () => {
  it("lists past transcripts with their date, language and length", async () => {
    render(<Area />);
    await screen.findByRole("button", { name: "Macroeconomics II, Lecture 7" });
    const first = within(row("Macroeconomics II, Lecture 7"));
    expect(first.getByText("13 Oct 2026")).toBeTruthy();
    expect(first.getByText("English")).toBeTruthy();
    expect(first.getByText("1h 45min")).toBeTruthy();
    expect(within(row("Droit des obligations, cours 5")).getByText("French")).toBeTruthy();
  });

  it("gives each row's icon buttons a tooltip with the short word of their label", async () => {
    render(<Area />);
    await screen.findByRole("button", { name: "Macroeconomics II, Lecture 7" });
    const icons = within(row("Macroeconomics II, Lecture 7")).getAllByRole("button").slice(1);
    expect(icons.map((icon) => icon.getAttribute("title"))).toEqual(["Open", "Copy", "Download", "Delete"]);
  });

  it("finds a transcript by its title and says when none matches", async () => {
    render(<Area />);
    const search = await screen.findByLabelText("Search transcripts");
    fireEvent.change(search, { target: { value: "droit" } });
    expect(screen.queryByRole("button", { name: "Macroeconomics II, Lecture 7" })).toBeNull();
    expect(screen.getByRole("button", { name: "Droit des obligations, cours 5" })).toBeTruthy();
    fireEvent.change(search, { target: { value: "physics" } });
    expect(screen.getByText("No transcript matches.")).toBeTruthy();
    expect(screen.queryByText("Title")).toBeNull();
  });

  it("opens a transcript from Rust and goes back to the list", async () => {
    render(<Area />);
    fireEvent.click(await screen.findByRole("button", { name: "Open Droit des obligations, cours 5" }));
    expect(await screen.findByRole("heading", { name: "Droit des obligations, cours 5" })).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("open_history", { id: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Back to History" }));
    expect(await screen.findByRole("heading", { name: "History" })).toBeTruthy();
  });

  it("copies a row's text, and exports that row's own file by its id", async () => {
    render(<Area />);
    fireEvent.click(await screen.findByRole("button", { name: "Copy Macroeconomics II, Lecture 7" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("[0:00:00] Macroeconomics II, Lecture 7\n"));
    expect(await screen.findByText("Copied the whole transcript.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Export Macroeconomics II, Lecture 7" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /\.srt/ }));
    expect(await screen.findByText("Exported to ~/Downloads/a.srt.")).toBeTruthy();
    expect(invoke).toHaveBeenLastCalledWith("export_transcript", { format: "srt", id: 2 });
  });

  it("does not show an old copy's toast again after a transcript was open", async () => {
    render(<Area />);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      fireEvent.click(await screen.findByRole("button", { name: "Copy Macroeconomics II, Lecture 7" }));
      expect(await screen.findByText("Copied the whole transcript.")).toBeTruthy();
      await act(async () => {});
      act(() => vi.advanceTimersByTime(4000));
      expect(screen.queryByRole("status")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Open Droit des obligations, cours 5" }));
      fireEvent.click(await screen.findByRole("button", { name: "Back to History" }));
      expect(await screen.findByRole("heading", { name: "History" })).toBeTruthy();
      expect(screen.queryByRole("status")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("deletes only after asking, and shows the rows Rust says are left", async () => {
    render(<Area />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Macroeconomics II, Lecture 7" }));
    expect(screen.getByRole("alertdialog", { name: "Delete this transcript?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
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

  it("shows the empty state", async () => {
    fake.handlers.set("history_rows", () => []);
    render(<Area />);
    expect(await screen.findByText("No transcripts yet")).toBeTruthy();
    expect(screen.getByText("Your finished transcripts will appear here.")).toBeTruthy();
    expect(screen.queryByLabelText("Search transcripts")).toBeNull();
  });

  it("shows where the rows will be while History loads", async () => {
    let send: (rows: HistoryRow[]) => void = () => undefined;
    fake.handlers.set("history_rows", () => new Promise<HistoryRow[]>((resolve) => (send = resolve)));
    render(<Area />);
    expect(await screen.findByText("Loading your transcripts…")).toBeTruthy();
    await act(async () => send(ROWS));
    expect(await screen.findByRole("button", { name: "Macroeconomics II, Lecture 7" })).toBeTruthy();
    expect(screen.queryByText("Loading your transcripts…")).toBeNull();
  });

  it("says when History could not be read, and reads it again on Retry", async () => {
    fake.handlers.set("history_rows", () => Promise.reject("History could not be read: bad"));
    render(<Area />);
    expect(await screen.findByText("History could not be read")).toBeTruthy();
    fake.handlers.set("history_rows", () => ROWS);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: "Macroeconomics II, Lecture 7" })).toBeTruthy();
  });
});
