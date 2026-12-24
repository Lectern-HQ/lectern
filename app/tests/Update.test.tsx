import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import { doneLecture, HISTORY_ROWS, MODELS_INSTALLED, queued, USABLE_LINK } from "./answers";
import { answerQueue, list } from "./fakeQueue";
import { fake, invoke } from "./fakeTauri";
import { allow, openSettings, pasteLink, pressTranscribe } from "./navigate";
import { queueView } from "./queueViews";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

let failInstall: (reason: unknown) => void;

beforeEach(() => {
  fake.handlers.clear();
  fake.handlers.set("model_status", () => MODELS_INSTALLED);
  fake.handlers.set("history_rows", () => HISTORY_ROWS);
  fake.handlers.set("unread_folders", () => []);
  fake.handlers.set("check_update", () => ({ kind: "available", version: "0.2.0" }));
  fake.handlers.set(
    "install_update",
    () =>
      new Promise((_, reject) => {
        failInstall = reject;
      }),
  );
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** Opens the app and presses the header's button for the newer version. */
async function install() {
  render(<App />);
  fireEvent.click(await within(await screen.findByRole("banner")).findByRole("button", { name: "Update to 0.2.0" }));
}

describe("a newer version on the home page", () => {
  it("is installed from the header, with its progress, and offers Try again when it failed", async () => {
    await install();
    expect(invoke).toHaveBeenCalledWith("install_update", expect.anything());
    expect(screen.queryByRole("button", { name: "Update to 0.2.0" })).toBeNull();
    act(() => fake.sendProgress({ done: 12e6, total: 40e6, minutesLeft: null }));
    expect(screen.getByRole("progressbar", { name: "Downloading Lectern 0.2.0" }).getAttribute("value")).toBe("30");
    expect(screen.getByText("30%. Lectern restarts with the new version when it is installed.")).toBeTruthy();
    await act(async () => failInstall({ kind: "updateFailed", problem: "offline" }));
    expect(screen.getByRole("alert").textContent).toContain("Lectern 0.2.0 could not be installed");
    expect(screen.getByText("Check your internet connection, then try again. Lectern keeps working with the version you have.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download from lecternstudy.com" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByRole("progressbar", { name: "Downloading Lectern 0.2.0" }).getAttribute("value")).toBe("0");
  });

  it("says how its download goes, and that it failed, also while the page is about a lecture", async () => {
    answerQueue();
    await install();
    act(() => list.show(queueView({ done: [doneLecture(1)] })));
    expect(screen.getByRole("progressbar", { name: "Downloading Lectern 0.2.0" })).toBeTruthy();
    await act(async () => failInstall({ kind: "updateFailed", problem: "offline" }));
    expect(screen.getByRole("alert").textContent).toContain("Lectern 0.2.0 could not be installed");
  });

  it("is downloaded from the website by a copy that cannot update itself", async () => {
    fake.handlers.set("open_plan_page", () => undefined);
    await install();
    await act(async () => failInstall({ kind: "updateFailed", problem: "cannotVerify" }));
    expect(screen.getByText("This copy of Lectern cannot update itself. Lectern keeps working with the version you have.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Download from lecternstudy.com" }));
    expect(invoke).toHaveBeenCalledWith("open_plan_page", { page: "download" });
  });

  it("words a failure that is not the update's own as another problem", async () => {
    await install();
    await act(async () => failInstall({ kind: "other", detail: "another job is running" }));
    expect(screen.getByText(/Something went wrong\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("is offered again in the header after Cancel, with no failure", async () => {
    fake.handlers.set("cancel_job", () => failInstall({ kind: "cancelled" }));
    await install();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    expect(invoke).toHaveBeenCalledWith("cancel_job");
    expect(screen.getByRole("button", { name: "Update to 0.2.0" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("is not offered during a job, which the restart would stop", async () => {
    fake.handlers.set("check_link", () => USABLE_LINK);
    answerQueue();
    render(<App />);
    await screen.findByRole("button", { name: "Update to 0.2.0" });
    await pasteLink();
    allow();
    pressTranscribe();
    await screen.findByRole("heading", { name: "Your lecture" });
    expect(screen.queryByRole("button", { name: "Update to 0.2.0" })).toBeNull();
  });

  it("is not installed from Settings while lectures run", async () => {
    answerQueue(queueView({ running: true, waiting: [queued(1)] }));
    render(<App />);
    const group = await openSettings("App");
    expect(await within(group).findByText(/It can be installed once your lectures are done\./)).toBeTruthy();
    expect(within(group).queryByRole("button", { name: "Install and restart" })).toBeNull();
  });

  it("is not retried while lectures run", async () => {
    answerQueue();
    await install();
    await act(async () => failInstall({ kind: "updateFailed", problem: "offline" }));
    act(() => list.show(queueView({ running: true, waiting: [queued(1)] })));
    expect(screen.getByRole("alert").textContent).toContain("It can be installed once your lectures are done.");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("is not offered when updates are not set up, the app is up to date, or the check failed", async () => {
    const answers = [() => ({ kind: "notSetUp" }), () => ({ kind: "upToDate" }), () => Promise.reject("offline")];
    for (const answer of answers) {
      fake.handlers.set("check_update", answer);
      const { unmount } = render(<App />);
      await screen.findByLabelText("Lecture link");
      await act(async () => undefined);
      expect(screen.queryByRole("button", { name: /^Update to/ })).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      unmount();
    }
  });
});
