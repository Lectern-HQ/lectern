import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Transcript } from "../src/api/tauri";
import { TranscriptScreen } from "../src/screens/TranscriptScreen";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

const TRANSCRIPT: Transcript = {
  title: "Macroeconomics II, Lecture 7",
  language: "en",
  silences: [],
  segments: [],
  fileName: "a.txt",
  media: null,
  passages: [
    { kind: "paragraph", start: 2321, clock: "0:38:41", text: "The key addition is the exchange rate." },
    { kind: "break", label: "Break skipped, 17 min" },
    {
      kind: "paragraph",
      start: 3487,
      clock: "0:58:07",
      text: "A floating Exchange Rate absorbs the exchange rate shock.",
    },
  ],
  text: "[0:38:41] The key addition is the exchange rate.\n",
  date: "2026-10-13",
  duration: 6300,
  folder: "~/Documents/Lectern Transcripts",
  historyId: 7,
  historyError: null,
  warnings: [],
};

const writeText = vi.fn();
let onBack: () => void;

beforeEach(() => {
  fake.handlers.clear();
  writeText.mockReset();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  onBack = vi.fn<() => void>();
  render(<TranscriptScreen transcript={TRANSCRIPT} onBack={onBack} />);
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** The search field. */
const search = () => screen.getByLabelText("Search in transcript");

describe("the transcript view", () => {
  it("shows the title, the day, the language, the length and the text with its times", () => {
    expect(screen.getByRole("heading", { name: "Macroeconomics II, Lecture 7" })).toBeTruthy();
    expect(screen.getByText("13 Oct 2026")).toBeTruthy();
    expect(screen.getByText("English")).toBeTruthy();
    expect(screen.getByText("1h 45min")).toBeTruthy();
    expect(screen.getByText("0:38:41")).toBeTruthy();
    expect(screen.getByRole("separator").textContent).toBe("Break skipped, 17 min");
    expect(screen.getByText("Break skipped, 17 min", { selector: ".chip" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("finds a phrase in any case, and steps through the matches both ways", () => {
    fireEvent.change(search(), { target: { value: "exchange rate" } });
    expect(screen.getByText("1 of 3")).toBeTruthy();
    expect(document.querySelectorAll("mark").length).toBe(3);
    expect(document.querySelector("mark.cur")?.textContent).toBe("exchange rate");
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(screen.getByText("2 of 3")).toBeTruthy();
    expect(document.querySelector("mark.cur")?.textContent).toBe("Exchange Rate");
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(screen.getByText("3 of 3")).toBeTruthy();
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(screen.getByText("1 of 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Previous match" }));
    expect(screen.getByText("3 of 3")).toBeTruthy();
    fireEvent.keyDown(search(), { key: "Enter", shiftKey: true });
    expect(screen.getByText("2 of 3")).toBeTruthy();
    fireEvent.keyDown(search(), { key: "a" });
    expect(screen.getByText("2 of 3")).toBeTruthy();
  });

  it("says when nothing matches, and shows no count without a search", () => {
    fireEvent.change(search(), { target: { value: "Keynes" } });
    expect(screen.getByText("No match")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(screen.getByText("No match")).toBeTruthy();
    fireEvent.change(search(), { target: { value: "  " } });
    expect(screen.queryByText("No match")).toBeNull();
    expect(screen.queryByRole("button", { name: "Next match" })).toBeNull();
  });

  it("copies the whole transcript as the .txt has it", async () => {
    writeText.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Copy all" }));
    expect(writeText).toHaveBeenCalledWith(TRANSCRIPT.text);
    expect((await screen.findByRole("status")).textContent).toBe("Copied the whole transcript.");
    writeText.mockRejectedValue(new Error("denied"));
    fireEvent.click(screen.getByRole("button", { name: "Copy all" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("The transcript could not be copied."));
  });

  it("exports through Rust in the format picked from the menu", async () => {
    fake.handlers.set("export_transcript", () => "~/Downloads/a.srt");
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    const menu = screen.getByRole("menu", { name: "Export as" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Plain text.txt", "Subtitles.srt", "Web subtitles.vtt"]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: /\.srt/ }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(invoke).toHaveBeenCalledWith("export_transcript", { format: "srt", id: 7 });
    expect((await screen.findByRole("status")).textContent).toBe("Exported to ~/Downloads/a.srt.");
  });

  it("says nothing when the save dialog is closed, and Rust's reason when it fails", async () => {
    fake.handlers.set("export_transcript", () => null);
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /\.txt/ }));
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
    fake.handlers.set("export_transcript", () => Promise.reject("the file could not be saved: disk full"));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /\.vtt/ }));
    expect((await screen.findByRole("status")).textContent).toBe("The file could not be saved: disk full.");
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("asks Rust to show the transcript in the Finder, and says why if it cannot", async () => {
    fake.handlers.set("show_transcript", () => undefined);
    fireEvent.click(screen.getByRole("button", { name: "Show in Finder" }));
    expect(invoke).toHaveBeenCalledWith("show_transcript", { id: 7 });
    await act(async () => {});
    expect(screen.queryByRole("status")).toBeNull();
    fake.handlers.set("show_transcript", () => Promise.reject("no transcript has been made yet"));
    fireEvent.click(screen.getByRole("button", { name: "Show in Finder" }));
    expect((await screen.findByRole("status")).textContent).toBe("No transcript has been made yet.");
  });

  it("shows how an action went in a toast that goes away by itself and comes back for a new one", async () => {
    writeText.mockResolvedValue(undefined);
    vi.useFakeTimers();
    try {
      fireEvent.click(screen.getByRole("button", { name: "Copy all" }));
      await act(async () => {});
      expect(screen.getByRole("status").textContent).toBe("Copied the whole transcript.");
      act(() => vi.advanceTimersByTime(4000));
      expect(screen.queryByRole("status")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Copy all" }));
      await act(async () => {});
      expect(screen.getByRole("status").textContent).toBe("Copied the whole transcript.");
    } finally {
      vi.useRealTimers();
    }
  });
});
