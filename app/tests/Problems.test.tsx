import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { JobFailure } from "../src/job/failures";
import { queued, skipped } from "./answers";
import { answerQueue, list } from "./fakeQueue";
import { calls, fake, invoke } from "./fakeTauri";
import { answerLicence } from "./licenceFake";
import { queueView } from "./queueViews";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

beforeEach(answerLicence);

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** Opens the app with `waiting` lectures the list stopped before because of `failure`. */
async function pausedBy(failure: JobFailure, waiting = 1) {
  answerQueue(queueView({ waiting: Array.from({ length: waiting }, (_, i) => queued(i + 1)), pausedBy: failure }));
  render(<App />);
  await screen.findByRole("heading", { level: 1 });
}

/** The names of the buttons that lead out of the problem, in order. */
const waysOut = () => [...document.querySelectorAll(".status-top button")].map((button) => button.textContent);

/** Presses `name`. */
const pressButton = (name: string) => act(async () => fireEvent.click(screen.getByRole("button", { name })));

/** What a browser's login that cannot be read carries. */
const DIA = { browser: "Dia" } as const;

/** The way out every single lecture has. */
const OTHER = "Paste another link";

describe("a problem that stops the list", () => {
  const CASES: [JobFailure, string, string[]][] = [
    [
      { kind: "notLoggedIn", host: "a.ch", browser: "Arc", unreadable: [], needsAccess: [] },
      "Log in to your lecture site",
      ["Log in here", "Try again", "Use another browser", OTHER],
    ],
    [{ kind: "needsAccess", ...DIA }, "Lectern cannot read Dia", ["Log in here", "Open System Settings", "Use another browser", OTHER]],
    [{ kind: "browserOpen", ...DIA }, "Close Dia first", ["Log in here", "Dia is closed, try again", OTHER]],
    [{ kind: "appBound", ...DIA }, "Dia keeps its login to itself", ["Log in here", "Use another browser", OTHER]],
    [{ kind: "notLoggedInInside", browser: null }, "Log in to your lecture site", ["Log in", OTHER]],
    [{ kind: "keychainDenied", ...DIA }, "Lectern could not read your login", ["Log in here", "Try again", OTHER]],
    [{ kind: "sessionExpired", ...DIA }, "Your login has expired", ["Log in here", "Try again", OTHER]],
    [{ kind: "insideLoginExpired" }, "Your login has expired", ["Log in", OTHER]],
    [{ kind: "diskFull" }, "Your disk is full", ["Try again", OTHER]],
    [{ kind: "notEnoughSpace", neededBytes: 2e9, freeBytes: 1e9 }, "Not enough free disk space", ["Try again", OTHER]],
    [{ kind: "toolMissing", tool: "ffmpeg" }, "Lectern is incomplete", ["Download from lecternstudy.com", OTHER]],
    [{ kind: "processorTooOld" }, "This computer cannot transcribe", ["Back to your lectures"]],
    [{ kind: "cancelled" }, "Transcription cancelled", [OTHER, "Start again"]],
    [{ kind: "other", detail: "boom" }, "The transcription stopped", ["Try again", OTHER]],
  ];
  it.each(CASES)("says why and what to do: %j", async (failure, title, buttons) => {
    await pausedBy(failure);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeTruthy();
    expect(waysOut()).toEqual(buttons);
    expect(document.querySelector(".status-top .btn-primary")?.textContent).toBe(buttons[0]);
    expect(document.body.innerHTML).not.toContain("SECRET");
  });

  it("says that the files were deleted only when Rust says so", async () => {
    await pausedBy({ kind: "other", detail: "boom", filesDeleted: false });
    expect(screen.queryByText(/Nothing was uploaded/)).toBeNull();
    act(() => list.show(queueView({ waiting: [queued(1)], pausedBy: { kind: "other", detail: "boom", filesDeleted: true } })));
    expect(screen.getByText("Boom. Nothing was uploaded, and the files Lectern made were deleted.")).toBeTruthy();
  });

  it("goes on by itself with every lecture after one login", async () => {
    let loggedIn = false;
    fake.handlers.set("log_in_inside", () => loggedIn);
    await pausedBy({ kind: "notLoggedInInside", browser: null }, 4);
    expect(screen.getByText(/You log in once, and all 4 lectures go on by themselves\./)).toBeTruthy();
    expect(waysOut()).toEqual(["Log in"]);
    await pressButton("Log in");
    expect(calls("log_in_inside")).toEqual([{ link: queued(1).link }]);
    expect(calls("start_queue")).toEqual([]);
    loggedIn = true;
    await pressButton("Log in");
    expect(calls("start_queue")).toHaveLength(1);
    expect(await screen.findByText(/^Lecture 1 of 4, checking your login\./, { selector: ".status-top p" })).toBeTruthy();
  });

  it("starts nothing when the login comes after the lecture was removed", async () => {
    let answer: (loggedIn: boolean) => void = () => undefined;
    fake.handlers.set("log_in_inside", () => new Promise<boolean>((resolve) => (answer = resolve)));
    await pausedBy({ kind: "insideLoginExpired" }, 2);
    await pressButton("Log in");
    await pressButton("Remove mediaserver.unige.ch/play/1");
    await act(async () => answer(true));
    expect(calls("start_queue")).toEqual([]);
    expect(screen.getByRole("heading", { name: "1 lecture is waiting" })).toBeTruthy();
  });

  it("says why the login window could not open, and stays", async () => {
    fake.handlers.set("log_in_inside", () => Promise.reject("the app's window is closed"));
    await pausedBy({ kind: "insideLoginExpired" });
    await pressButton("Log in");
    expect(screen.getByText("The app's window is closed.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Your login has expired" })).toBeTruthy();
  });

  it("leads to the browser's login in Settings", async () => {
    await pausedBy({ kind: "notLoggedInInside", browser: null });
    await pressButton("The window does not work? Use a browser's login");
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Logins" }));
  });

  it("opens Full Disk Access in System Settings, and the website for a new copy", async () => {
    fake.handlers.set("open_full_disk_access_settings", () => undefined);
    await pausedBy({ kind: "needsAccess", browser: "Safari" });
    await pressButton("Open System Settings");
    expect(calls("open_full_disk_access_settings")).toHaveLength(1);
    act(() => list.show(queueView({ waiting: [queued(1)], pausedBy: { kind: "toolMissing", tool: "ffmpeg" } })));
    await pressButton("Download from lecternstudy.com");
    expect(calls("open_plan_page")).toEqual([{ page: "download" }]);
  });

  it("clears every link only under a button that says so", async () => {
    await pausedBy({ kind: "processorTooOld" }, 3);
    expect(waysOut()).toEqual(["Clear the list"]);
  });
});

describe("the one lecture with a problem of its own", () => {
  it.each<JobFailure>([
    { kind: "unsupportedSite" },
    { kind: "protectedStream" },
    { kind: "unsupportedStream" },
    { kind: "tooBig", maxBytes: 12e9 },
    { kind: "tooLong", maxHours: 6 },
  ])("offers another link, and is not said twice: %j", async (failure) => {
    answerQueue(queueView({ didNotWork: [skipped(1, failure)] }));
    render(<App />);
    await screen.findByRole("alert");
    expect(waysOut()).toEqual([OTHER]);
    expect(screen.queryByText("Did not work")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: OTHER }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Lecture link")));
  });

  it("is tried again with its language, in place of the one that failed", async () => {
    const lecture = { ...skipped(1, { kind: "notFound", detail: "the page is gone" }), language: "fr" as const };
    answerQueue(queueView({ didNotWork: [lecture] }));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByRole("button", { name: "Stop" });
    expect(calls("add_to_queue")).toEqual([{ link: lecture.link, language: "fr", teacherAllows: true }]);
    await waitFor(() => expect(calls("remove_from_queue")).toEqual([{ id: 1 }]));
    expect(screen.queryByText("Did not work")).toBeNull();
  });
});
