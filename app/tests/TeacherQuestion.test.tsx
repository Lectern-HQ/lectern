import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TranscribeScreen } from "../src/screens/TranscribeScreen";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

const LINK = "https://video.uni.example/play/7";
let onTranscribe: (link: string, language: string) => void;

beforeEach(() => {
  fake.handlers.clear();
  fake.handlers.set("check_link", () => ({
    kind: "usable",
    host: "video.uni.example",
    browser: "Arc",
    unreadable: [],
    needsAccess: [],
  }));
  onTranscribe = vi.fn<(link: string, language: string) => void>();
  render(<TranscribeScreen onTranscribe={onTranscribe} />);
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** Types `link` and presses Transcribe, so the question is asked. */
function ask(link = LINK) {
  fireEvent.change(screen.getByLabelText("Lecture link"), { target: { value: link } });
  fireEvent.click(screen.getByRole("button", { name: "Transcribe" }));
  expect(screen.getByRole("alertdialog", { name: "Does your teacher allow downloads?" })).toBeTruthy();
}

describe("the teacher's permission", () => {
  it("starts the job only when the user says downloads are allowed", () => {
    ask();
    fireEvent.click(screen.getByRole("button", { name: "It is allowed" }));
    expect(onTranscribe).toHaveBeenCalledWith(LINK, "en");
  });

  it("downloads nothing when they are not, and says so until the link changes", () => {
    ask();
    fireEvent.click(screen.getByRole("button", { name: "It is not allowed" }));
    expect(onTranscribe).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByText("Downloads are turned off for this lecture")).toBeTruthy();
    expect(screen.getByText("Lectern did not download it.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Lecture link"), { target: { value: "https://video.uni.example/play/8" } });
    expect(screen.queryByText("Downloads are turned off for this lecture")).toBeNull();
  });

  it("keeps a refused link from being asked about again until it changes", async () => {
    ask();
    expect(await screen.findByText("The link looks fine.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "It is not allowed" }));
    const transcribe = screen.getByRole("button", { name: "Transcribe" }) as HTMLButtonElement;
    expect(transcribe.disabled).toBe(true);
    expect(screen.queryByText("The link looks fine.")).toBeNull();
    fireEvent.submit(screen.getByLabelText("Lecture link"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.change(screen.getByLabelText("Lecture link"), { target: { value: "https://video.uni.example/play/8" } });
    expect(transcribe.disabled).toBe(false);
    expect(onTranscribe).not.toHaveBeenCalled();
  });

  it.each([
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
    ["the close button", () => fireEvent.click(screen.getByRole("button", { name: "Close" }))],
  ])("cancels with %s: nothing starts, nothing is recorded, focus goes back", (_, close) => {
    fireEvent.change(screen.getByLabelText("Lecture link"), { target: { value: LINK } });
    const transcribe = screen.getByRole("button", { name: "Transcribe" }) as HTMLButtonElement;
    transcribe.focus(); // jsdom's click does not move the focus
    ask();
    expect(document.activeElement).not.toBe(transcribe);
    close();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onTranscribe).not.toHaveBeenCalled();
    expect(screen.queryByText("Downloads are turned off for this lecture")).toBeNull();
    expect(transcribe.disabled).toBe(false);
    expect(document.activeElement).toBe(transcribe);
    fireEvent.click(transcribe);
    expect(screen.getByRole("alertdialog", { name: "Does your teacher allow downloads?" })).toBeTruthy();
  });

  it("ignores other keys", () => {
    ask();
    fireEvent.keyDown(document, { key: "Enter" });
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("goes back to an empty link with Back to start", () => {
    ask();
    fireEvent.click(screen.getByRole("button", { name: "It is not allowed" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to start" }));
    expect((screen.getByLabelText("Lecture link") as HTMLInputElement).value).toBe("");
    expect(screen.queryByText("Downloads are turned off for this lecture")).toBeNull();
  });
});
