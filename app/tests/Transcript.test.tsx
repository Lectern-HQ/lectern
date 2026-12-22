import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setPlatform } from "../src/job/platform";
import { TranscriptScreen } from "../src/screens/TranscriptScreen";
import { TRANSCRIPT } from "./answers";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

const writeText = vi.fn();
let onBack: () => void;

beforeEach(() => {
  fake.handlers.clear();
  writeText.mockReset();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  onBack = vi.fn<() => void>();
  render(<TranscriptScreen transcript={TRANSCRIPT} back={{ label: "Lectures", onBack }} />);
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** The search field. */
const search = () => screen.getByLabelText("Search this transcript");

/** Opens the search from its button. */
const openSearch = () => fireEvent.click(screen.getByRole("button", { name: "Search" }));

/** The button that copies the text, whatever it says. */
const copyButton = () => screen.getByRole("button", { name: /^Cop/ });

describe("the transcript view", () => {
  it("shows the title, the day, the language, the length and the text with its times", () => {
    expect(screen.getByRole("heading", { name: "Macroeconomics II, Lecture 7" })).toBeTruthy();
    expect(screen.getByText(/^English, 13 Oct 2026, 1h 45min\./)).toBeTruthy();
    expect(screen.getByText("0:38:41")).toBeTruthy();
    expect(screen.getByRole("separator").textContent).toBe("Break skipped, 17 min");
    fireEvent.click(screen.getByRole("button", { name: "Lectures" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("finds a phrase in any case, and steps through the matches both ways", () => {
    openSearch();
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
    openSearch();
    fireEvent.change(search(), { target: { value: "Keynes" } });
    expect(screen.getByText("No match")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next match" }));
    expect(screen.getByText("No match")).toBeTruthy();
    fireEvent.change(search(), { target: { value: "  " } });
    expect(screen.queryByText("No match")).toBeNull();
    expect(screen.queryByRole("button", { name: "Next match" })).toBeNull();
  });

  it("opens the search with the focus in it, and closes it without a trace", () => {
    expect(screen.queryByLabelText("Search this transcript")).toBeNull();
    openSearch();
    expect(document.activeElement).toBe(search());
    fireEvent.change(search(), { target: { value: "rate" } });
    fireEvent.keyDown(screen.getByRole("button", { name: "Next match" }), { key: "Escape" });
    expect(document.querySelector("mark")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Search" }));
    openSearch();
    expect((search() as HTMLInputElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Close search" }));
    expect(screen.getByRole("button", { name: "Search" })).toBeTruthy();
  });

  it("opens the search and moves in it with the system's keys", () => {
    fireEvent.keyDown(document.body, { key: "g", metaKey: true });
    fireEvent.change(search(), { target: { value: "exchange rate" } });
    fireEvent.keyDown(document.body, { key: "g", metaKey: true });
    expect(screen.getByText("2 of 3")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "g", metaKey: true, shiftKey: true });
    expect(screen.getByText("1 of 3")).toBeTruthy();
    screen.getByRole("button", { name: "Next match" }).focus();
    expect(fireEvent.keyDown(document.body, { key: "f", metaKey: true })).toBe(false);
    expect(document.activeElement).toBe(search());
    expect((search() as HTMLInputElement).selectionEnd).toBe("exchange rate".length);
  });

  it("leaves the search alone while a question is open, and other keys to the page", () => {
    const question = document.body.appendChild(document.createElement("div"));
    question.setAttribute("aria-modal", "true");
    fireEvent.keyDown(document.body, { key: "f", metaKey: true });
    question.remove();
    expect(fireEvent.keyDown(document.body, { key: "f" })).toBe(true);
    expect(screen.queryByLabelText("Search this transcript")).toBeNull();
  });

  it("does not step while a letter is still being composed", () => {
    openSearch();
    fireEvent.change(search(), { target: { value: "rate" } });
    fireEvent.keyDown(search(), { key: "Enter", isComposing: true });
    expect(screen.getByText("1 of 3")).toBeTruthy();
  });

  it("copies the whole transcript as the .txt has it", async () => {
    writeText.mockResolvedValue(undefined);
    fireEvent.click(copyButton());
    expect(writeText).toHaveBeenCalledWith(TRANSCRIPT.text);
    expect(copyButton().textContent).toBe("Copy all");
    await waitFor(() => expect(copyButton().textContent).toBe("Copied"));
    expect(screen.getByRole("status").textContent).toBe("Copied the whole transcript.");
    expect(document.querySelector(".toast")).toBeNull();
    writeText.mockRejectedValue(new Error("denied"));
    fireEvent.click(copyButton());
    expect((await screen.findByRole("alert")).textContent).toBe("The transcript could not be copied.");
    expect(copyButton().textContent).toBe("Copy all");
  });

  it("saves a copy through Rust in the format picked from the menu", async () => {
    fake.handlers.set("export_transcript", () => "~/Downloads/a.srt");
    fireEvent.click(screen.getByRole("button", { name: "Save a copy" }));
    const menu = screen.getByRole("menu", { name: "Save a copy as" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual(["Plain text.txt", "Subtitles.srt", "Web subtitles.vtt"]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: /\.srt/ }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(invoke).toHaveBeenCalledWith("export_transcript", { format: "srt", id: 7 });
    expect((await screen.findByText("Copy saved to Downloads/a.srt")).getAttribute("role")).toBe("status");
  });

  it("says nothing when the save dialog is closed, and Rust's reason when it fails", async () => {
    fake.handlers.set("export_transcript", () => null);
    fireEvent.click(screen.getByRole("button", { name: "Save a copy" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /\.txt/ }));
    await act(async () => {});
    expect(document.querySelector(".toast")).toBeNull();
    fake.handlers.set("export_transcript", () => Promise.reject("the file could not be saved: the disk is full"));
    fireEvent.click(screen.getByRole("button", { name: "Save a copy" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /\.vtt/ }));
    expect((await screen.findByRole("alert")).textContent).toBe("The file could not be saved: the disk is full.");
    fireEvent.click(screen.getByRole("button", { name: "Save a copy" }));
    fireEvent.click(screen.getByRole("button", { name: "Save a copy" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("asks Rust to show the transcript in the Finder, and says why if it cannot", async () => {
    fake.handlers.set("show_transcript", () => undefined);
    fireEvent.click(screen.getByRole("button", { name: "Show in Finder" }));
    expect(invoke).toHaveBeenCalledWith("show_transcript", { id: 7 });
    await act(async () => {});
    expect(document.querySelector(".toast")).toBeNull();
    fake.handlers.set("show_transcript", () => Promise.reject("this transcript's files can no longer be found"));
    fireEvent.click(screen.getByRole("button", { name: "Show in Finder" }));
    expect((await screen.findByRole("alert")).textContent).toBe("This transcript's files can no longer be found.");
  });

  it("shows how an action went for a while, and again for a new one", async () => {
    writeText.mockResolvedValue(undefined);
    fake.handlers.set("export_transcript", () => "D:\\Lectures\\a.txt");
    vi.useFakeTimers();
    try {
      for (const _ of [1, 2]) {
        fireEvent.click(copyButton());
        await act(async () => {});
        expect(copyButton().textContent).toBe("Copied");
        act(() => vi.advanceTimersByTime(4000));
        expect(copyButton().textContent).toBe("Copy all");
      }
      fireEvent.click(screen.getByRole("button", { name: "Save a copy" }));
      fireEvent.click(screen.getByRole("menuitem", { name: /\.txt/ }));
      await act(async () => {});
      expect(document.querySelector(".toast")?.textContent).toBe("Copy saved to D:\\Lectures\\a.txt");
      act(() => vi.advanceTimersByTime(4000));
      expect(document.querySelector(".toast")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("other transcripts", () => {
  beforeEach(cleanup);
  afterEach(() => setPlatform("macos"));

  it("say when no speech was found", () => {
    render(<TranscriptScreen transcript={{ ...TRANSCRIPT, passages: [], text: "" }} back={{ label: "Lectures", onBack }} />);
    expect(screen.getByText("No speech was found in this recording.")).toBeTruthy();
  });

  it("say the language was detected, not which one, when Lectern chose it", () => {
    render(<TranscriptScreen transcript={{ ...TRANSCRIPT, language: "auto" }} back={{ label: "Lectures", onBack }} />);
    expect(screen.getByText(/^Language detected, 13 Oct 2026, 1h 45min\./)).toBeTruthy();
  });

  it("show the file in its folder on Windows, and answer F3", () => {
    setPlatform("windows");
    render(<TranscriptScreen transcript={TRANSCRIPT} back={{ label: "Lectures", onBack }} />);
    expect(screen.getByRole("button", { name: "Show in folder" })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "F3" });
    expect(document.activeElement).toBe(search());
  });
});
