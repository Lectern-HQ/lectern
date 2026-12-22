import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import { MODELS_INSTALLED, transcriptOf, USABLE_LINK } from "./answers";
import { fake, invoke } from "./fakeTauri";
import { goHome } from "./navigate";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

beforeEach(() => {
  fake.handlers.clear();
  fake.handlers.set("check_link", () => USABLE_LINK);
  fake.handlers.set("model_status", () => MODELS_INSTALLED);
  fake.handlers.set("watch_quit", () => undefined);
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

describe("the home page's first visit", () => {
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

describe("the home page's Recent list", () => {
  const rows = [
    { id: 3, title: "Macroeconomics II, Lecture 7", language: "en", date: "2026-10-13", duration: 6300 },
    { id: 2, title: "Droit des obligations, cours 5", language: "fr", date: "2026-10-02", duration: 7320 },
    { id: 1, title: "Statistics, Lecture 4", language: "en", date: "2026-09-29", duration: 5280 },
    { id: 0, title: "Oldest lecture", language: "de", date: "2026-09-25", duration: 5580 },
  ];

  it("lists the three latest transcripts, opens one and goes back", async () => {
    fake.handlers.set("history_rows", () => rows);
    fake.handlers.set("open_history", () => transcriptOf(rows[1]));
    render(<App />);
    const recent = await screen.findByRole("region", { name: "Recent" });
    expect(within(recent).getByText("French, 2 Oct 2026, 2h 02min")).toBeTruthy();
    expect(within(recent).queryByText("Oldest lecture")).toBeNull();
    fireEvent.click(within(recent).getByRole("button", { name: /Droit des obligations/ }));
    expect(await screen.findByRole("heading", { name: "Droit des obligations, cours 5" })).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("open_history", { id: 2 });
    goHome();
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
