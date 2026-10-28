import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TranscribeScreen } from "../src/screens/TranscribeScreen";
import { fake, fakePermissions, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fake.handlers.clear();
  fakePermissions();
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
  it("keeps Transcribe off while empty or when the Rust side finds the link unusable", async () => {
    fake.handlers.set("check_link", () => ({ kind: "unusable", problem: "only https links are accepted" }));
    render(<TranscribeScreen onTranscribe={() => {}} />);
    const button = screen.getByRole("button", { name: "Transcribe" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.queryByText(/^Example:/)).toBeNull();
    type("http://mediaserver.unige.ch/play/1");
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByRole("alert").textContent).toBe(
      "Only https links are accepted. Paste the address from the top bar of your browser.",
    );
    expect(button.disabled).toBe(true);
    expect(screen.queryByText(/logged in/)).toBeNull();
  });

  it("shows the chosen browser's login before a link, with Change to Settings", async () => {
    fake.handlers.set("check_link", () => ({ kind: "usable", host: "a.ch", browser: "Arc", unreadable: [], needsAccess: [] }));
    const onChange = vi.fn();
    render(<TranscribeScreen onTranscribe={() => {}} browser="Dia" onChangeBrowser={onChange} />);
    expect(screen.getByText("Using your Dia login")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(onChange).toHaveBeenCalled();
    type("https://a.ch/play/1");
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByText("Using your Arc login")).toBeTruthy();
  });

  it("names the browser that is logged in to the site", async () => {
    fake.handlers.set("check_link", () => ({ kind: "usable", host: "mediaserver.unige.ch", browser: "Dia", unreadable: [], needsAccess: [] }));
    render(<TranscribeScreen onTranscribe={() => {}} />);
    type("https://mediaserver.unige.ch/play/1");
    expect(screen.getByText("Checking which browser is logged in…")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByText("Using your Dia login")).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("check_link", { link: "https://mediaserver.unige.ch/play/1" });
  });

  it("says when no browser is logged in, and stays quiet if the check fails", async () => {
    fake.handlers.set("check_link", () => ({ kind: "usable", host: "a.ch", browser: null, unreadable: [], needsAccess: [] }));
    render(<TranscribeScreen onTranscribe={() => {}} />);
    type("https://a.ch/1");
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.getByText("No login for a.ch")).toBeTruthy();

    fake.handlers.set("check_link", () => {
      throw new Error("failed");
    });
    type("https://b.ch/1");
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(screen.queryByText(/logged in/)).toBeNull();
  });

  it("checks only the last link typed", async () => {
    fake.handlers.set("check_link", ({ link }) => ({ kind: "usable", host: "x", browser: String(link), unreadable: [], needsAccess: [] }));
    render(<TranscribeScreen onTranscribe={() => {}} />);
    type("https://a.ch/1");
    type("https://a.ch/12");
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("transcribes in the chosen language, English by default", async () => {
    const onTranscribe = vi.fn();
    fake.handlers.set("check_link", () => ({ kind: "usable", host: "a.ch", browser: "Dia", unreadable: [], needsAccess: [] }));
    render(<TranscribeScreen onTranscribe={onTranscribe} />);
    type("https://a.ch/1");
    fireEvent.click(screen.getByRole("button", { name: "Transcribe" }));
    fireEvent.click(await screen.findByRole("button", { name: "I have the teacher's permission to download this recording" }));
    await waitFor(() => expect(onTranscribe).toHaveBeenLastCalledWith("https://a.ch/1", "en"));
    fireEvent.change(screen.getByLabelText("Transcript language"), { target: { value: "auto" } });
    fireEvent.submit(screen.getByRole("button", { name: "Transcribe" }));
    await waitFor(() => expect(onTranscribe).toHaveBeenLastCalledWith("https://a.ch/1", "auto"));
  });

  it("asks for the teacher's permission with the answer in focus, and a refusal starts nothing", async () => {
    const onTranscribe = vi.fn();
    fake.handlers.set("check_link", () => ({ kind: "usable", host: "a.ch", browser: "Dia", unreadable: [], needsAccess: [] }));
    render(<TranscribeScreen onTranscribe={onTranscribe} />);
    type("https://a.ch/1");
    fireEvent.click(screen.getByRole("button", { name: "Transcribe" }));
    expect(await screen.findByRole("alertdialog", { name: "Do you have your teacher's permission?" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "I have the teacher's permission to download this recording" }));
    fireEvent.click(screen.getByRole("button", { name: "It is not allowed" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onTranscribe).not.toHaveBeenCalled();
  });
});
