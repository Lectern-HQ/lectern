import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { DroppedCookies, GeneralSettings } from "../src/api/tauri";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

const LINK = "https://mediaserver.unige.ch/play/311754";
let general: GeneralSettings;
let dropped: DroppedCookies | null;

beforeEach(() => {
  general = { language: null, outputFolder: "~/Documents/Lectern Transcripts", keepMedia: false, deleteDropped: null };
  dropped = { fileName: "cookies.txt", host: "mediaserver.unige.ch", count: 2 };
  fake.handlers.clear();
  fake.handlers.set("model_status", () => ({ installed: true, downloadBytes: 0, totalBytes: 1_624_000_000, freeBytes: null }));
  fake.handlers.set("watch_quit", () => undefined);
  fake.handlers.set("watch_drops", () => new Promise(() => undefined));
  fake.handlers.set("general_settings", () => general);
  fake.handlers.set("check_link", () => ({
    kind: "usable",
    host: "mediaserver.unige.ch",
    browser: "Dia",
    unreadable: [],
    needsAccess: [],
  }));
  fake.handlers.set("dropped_cookies", () => dropped);
  fake.handlers.set("forget_dropped", () => undefined);
  fake.handlers.set(
    "choose_delete_dropped",
    (args) => (general = { ...general, deleteDropped: args.delete as boolean }),
  );
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** Opens the main screen with the lecture link typed in. */
async function withLink() {
  render(<App />);
  fireEvent.change(await screen.findByLabelText("Lecture link"), { target: { value: LINK } });
  expect(await screen.findByText("Using your Dia login")).toBeTruthy();
}

describe("dropping a cookies.txt", () => {
  it("shows where to drop while a file is dragged over the window", async () => {
    await withLink();
    act(() => fake.sendDrop({ kind: "hover" }));
    expect(screen.getByText("Drop your cookies.txt to log in with it")).toBeTruthy();
    act(() => fake.sendDrop({ kind: "leave" }));
    expect(screen.queryByText("Drop your cookies.txt to log in with it")).toBeNull();
  });

  it("uses the file Rust took, and asks once whether to delete it after use", async () => {
    await withLink();
    act(() => fake.sendDrop({ kind: "taken", fileName: "cookies.txt" }));
    expect(await screen.findByText("Using cookies.txt for mediaserver.unige.ch")).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("dropped_cookies", { link: LINK });
    expect(screen.queryByText("Using your Dia login")).toBeNull();
    const dialog = screen.getByRole("alertdialog", { name: "Delete the cookies.txt after use?" });
    expect(dialog.textContent).toContain("permanently");
    fireEvent.click(screen.getByRole("button", { name: "Delete after use" }));
    expect(invoke).toHaveBeenCalledWith("choose_delete_dropped", { delete: true });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("can keep the file, and asks nothing once the user has answered", async () => {
    await withLink();
    act(() => fake.sendDrop({ kind: "taken", fileName: "cookies.txt" }));
    fireEvent.click(await screen.findByRole("button", { name: "Keep the file" }));
    expect(invoke).toHaveBeenCalledWith("choose_delete_dropped", { delete: false });
    cleanup();
    general = { ...general, deleteDropped: true };
    await withLink();
    act(() => fake.sendDrop({ kind: "taken", fileName: "cookies.txt" }));
    await screen.findByText("Using cookies.txt for mediaserver.unige.ch");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("says when the file has no login for the site, and opens the guide again on Change", async () => {
    dropped = { fileName: "export.txt", host: "mediaserver.unige.ch", count: 0 };
    general = { ...general, deleteDropped: false };
    await withLink();
    act(() => fake.sendDrop({ kind: "taken", fileName: "export.txt" }));
    expect(await screen.findByText("export.txt has no login for mediaserver.unige.ch")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(invoke).toHaveBeenCalledWith("forget_dropped");
    expect(await screen.findByText("Using your Dia login")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Log in with a cookies.txt" })).toBeTruthy();
    expect((screen.getByRole("switch", { name: /cookies\.txt instead/ }) as HTMLInputElement).checked).toBe(true);
  });

  it("stops using the file when the cookies.txt switch is turned off", async () => {
    general = { ...general, deleteDropped: false };
    await withLink();
    act(() => fake.sendDrop({ kind: "taken", fileName: "cookies.txt" }));
    await screen.findByText("Using cookies.txt for mediaserver.unige.ch");
    const toggle = screen.getByRole("switch", { name: /cookies\.txt instead/ }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    expect(invoke).toHaveBeenCalledWith("forget_dropped");
    expect(await screen.findByText("Using your Dia login")).toBeTruthy();
    expect(toggle.checked).toBe(false);
    expect(screen.queryByRole("region", { name: "Log in with a cookies.txt" })).toBeNull();
  });

  it("says why Rust refused a drop", async () => {
    await withLink();
    act(() => fake.sendDrop({ kind: "refused", reason: "Drop one file at a time. 3 files were dropped.", kept: null }));
    expect(screen.getByRole("alert").textContent).toBe("Drop one file at a time. 3 files were dropped.");
  });

  it("keeps showing the file Rust kept after a refused drop", async () => {
    general = { ...general, deleteDropped: false };
    await withLink();
    act(() => fake.sendDrop({ kind: "taken", fileName: "cookies.txt" }));
    await screen.findByText("Using cookies.txt for mediaserver.unige.ch");
    act(() => fake.sendDrop({ kind: "refused", reason: "notes.pdf is not a cookies.txt. Drop a cookies.txt file.", kept: "cookies.txt" }));
    expect(screen.getByText("Using cookies.txt for mediaserver.unige.ch")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("notes.pdf is not a cookies.txt. Drop a cookies.txt file.");
  });

  it("explains how to export a cookies.txt", async () => {
    await withLink();
    fireEvent.click(screen.getByText("Log in with a cookies.txt instead"));
    const steps = screen.getAllByRole("listitem").map((item) => item.textContent);
    expect(steps.at(-1)).toContain("You can also drop a cookies.txt anywhere in this window.");
    expect(screen.getByRole("img", { name: "Drop zone for a cookies.txt file" }).textContent).toBe("Drop your cookies.txt here");
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("watch_drops", expect.anything()));
  });
});
