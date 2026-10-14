import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TranscribeScreen } from "../src/screens/TranscribeScreen";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fake.handlers.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  invoke.mockClear();
});

function type(text: string) {
  fireEvent.change(screen.getByLabelText("Lecture link"), { target: { value: text } });
}

describe("the main screen", () => {
  it("keeps Transcribe off until an https link is pasted, and explains why", () => {
    render(<TranscribeScreen onTranscribe={() => {}} />);
    const button = screen.getByRole("button", { name: "Transcribe" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText(/copy its address from the top bar/)).toBeTruthy();
    type("http://mediaserver.unige.ch/play/1");
    expect(screen.getByRole("alert").textContent).toMatch(/https links only/);
    expect(button.disabled).toBe(true);
  });

  it("names the browser that is logged in to the site", async () => {
    fake.handlers.set("login_status", () => ({ host: "mediaserver.unige.ch", browser: "Dia", unreadable: [] }));
    render(<TranscribeScreen onTranscribe={() => {}} />);
    type("https://mediaserver.unige.ch/play/1");
    expect(screen.getByText("Checking which browser is logged in…")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByText("Using your Dia login")).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("login_status", { link: "https://mediaserver.unige.ch/play/1" });
  });

  it("says when no browser is logged in, and stays quiet if the check fails", async () => {
    fake.handlers.set("login_status", () => ({ host: "a.ch", browser: null, unreadable: [] }));
    render(<TranscribeScreen onTranscribe={() => {}} />);
    type("https://a.ch/1");
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByText(/No browser is logged in to a\.ch/)).toBeTruthy();

    fake.handlers.set("login_status", () => {
      throw new Error("failed");
    });
    type("https://b.ch/1");
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.queryByText(/logged in/)).toBeNull();
  });

  it("checks only the last link typed", async () => {
    fake.handlers.set("login_status", ({ link }) => ({ host: "x", browser: String(link), unreadable: [] }));
    render(<TranscribeScreen onTranscribe={() => {}} />);
    type("https://a.ch/1");
    type("https://a.ch/12");
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("transcribes in the chosen language, English by default", () => {
    const onTranscribe = vi.fn();
    fake.handlers.set("login_status", () => ({ host: "a.ch", browser: "Dia", unreadable: [] }));
    render(<TranscribeScreen onTranscribe={onTranscribe} />);
    type("https://a.ch/1");
    fireEvent.click(screen.getByRole("button", { name: "Transcribe" }));
    expect(onTranscribe).toHaveBeenLastCalledWith("https://a.ch/1", "en");
    fireEvent.change(screen.getByLabelText("Transcript language"), { target: { value: "auto" } });
    fireEvent.submit(screen.getByRole("button", { name: "Transcribe" }));
    expect(onTranscribe).toHaveBeenLastCalledWith("https://a.ch/1", "auto");
  });
});
