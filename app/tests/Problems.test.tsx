import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { JobFailure } from "../src/job/failures";
import { BROWSER_LOGIN_OFF, BROWSER_LOGIN_ON, GENERAL, queued, skipped, USABLE_LINK, WILL_LOG_IN } from "./answers";
import { answerQueue, list } from "./fakeQueue";
import { calls, fake, invoke } from "./fakeTauri";
import { answerLicence } from "./licenceFake";
import { allow, goHome, openSettings, TEACHER } from "./navigate";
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

/** Has the login window stay open until the test says how it closed. */
function holdLogin() {
  let close: (loggedIn: boolean) => void = () => undefined;
  fake.handlers.set("log_in_inside", () => new Promise<boolean>((resolve) => (close = resolve)));
  return (loggedIn: boolean) => close(loggedIn);
}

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
    [{ kind: "needsAccess", ...DIA }, "Lectern cannot read Dia", ["Log in here", "Try again", "Open System Settings", OTHER]],
    [{ kind: "browserOpen", ...DIA }, "Close Dia first", ["Log in here", "Dia is closed, try again", OTHER]],
    [{ kind: "appBound", ...DIA }, "Dia keeps its login to itself", ["Log in here", "Try again", "Use another browser", OTHER]],
    [{ kind: "notLoggedInInside", browser: null }, "Log in to your lecture site", ["Log in", "Try again", OTHER]],
    [{ kind: "keychainDenied", ...DIA }, "Lectern could not read your login", ["Log in here", "Try again", OTHER]],
    [{ kind: "sessionExpired", ...DIA }, "Your login has expired", ["Log in here", "Try again", OTHER]],
    [{ kind: "insideLoginExpired" }, "Your login has expired", ["Log in", OTHER]],
    [{ kind: "unreachable" }, "The lecture site cannot be reached", ["Try again", OTHER]],
    [{ kind: "diskFull" }, "Your disk is full", ["Try again", OTHER]],
    [{ kind: "notEnoughSpace", neededBytes: 2e9, freeBytes: 1e9 }, "Not enough free disk space", ["Try again", OTHER]],
    [
      { kind: "folderUnusable", folder: "~/Documents/Lectern Transcripts" },
      "Lectern cannot save your transcripts",
      ["Try again", "Choose another folder", OTHER],
    ],
    [{ kind: "toolMissing", tool: "ffmpeg" }, "Lectern is incomplete", ["Download from lecternstudy.com", OTHER]],
    [{ kind: "processorTooOld" }, "This computer cannot transcribe", ["Back to your lectures"]],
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
    expect(screen.getByText(/ What happened: boom\. Nothing was uploaded, and the files Lectern made were deleted\.$/)).toBeTruthy();
  });

  it("goes on by itself with every lecture after one login", async () => {
    let loggedIn = false;
    fake.handlers.set("log_in_inside", () => loggedIn);
    await pausedBy({ kind: "notLoggedInInside", browser: null }, 4);
    expect(screen.getByText(/You log in once, and all 4 lectures go on by themselves\./)).toBeTruthy();
    expect(waysOut()).toEqual(["Log in", "Try again"]);
    await pressButton("Log in");
    expect(calls("log_in_inside")).toEqual([{ link: queued(1).link }]);
    expect(calls("start_queue")).toEqual([]);
    loggedIn = true;
    await pressButton("Log in");
    expect(calls("start_queue")).toHaveLength(1);
    expect(await screen.findByText(/^Lecture 1 of 4, checking your login\./, { selector: ".status-top p" })).toBeTruthy();
  });

  it("starts nothing when the login comes after the lecture was removed", async () => {
    const answer = holdLogin();
    await pausedBy({ kind: "insideLoginExpired" }, 2);
    await pressButton("Log in");
    await pressButton("Remove mediaserver.unige.ch/play/1");
    await act(async () => answer(true));
    expect(calls("start_queue")).toEqual([]);
    expect(screen.getByRole("heading", { name: "1 lecture is waiting" })).toBeTruthy();
  });

  it("goes on by itself also when Settings shows by the time the user is logged in", async () => {
    const answer = holdLogin();
    await pausedBy({ kind: "insideLoginExpired" }, 2);
    await pressButton("Log in");
    await openSettings();
    await act(async () => answer(true));
    expect(calls("start_queue")).toHaveLength(1);
    goHome();
    expect(screen.getByText(/^Lecture 1 of 2, /, { selector: ".status-top p" })).toBeTruthy();
  });

  it.each([
    ["the list was cleared", queueView()],
    ["another problem stopped it", queueView({ waiting: [queued(1)], pausedBy: { kind: "diskFull" } })],
  ])("starts nothing when the login comes after %s while Settings shows", async (_, now) => {
    const answer = holdLogin();
    await pausedBy({ kind: "insideLoginExpired" });
    await pressButton("Log in");
    await openSettings();
    act(() => list.show(now));
    await act(async () => answer(true));
    expect(calls("start_queue")).toEqual([]);
  });

  it("has the link typed under it checked again after the login, so Add asks for none", async () => {
    fake.handlers.set("check_link", () => WILL_LOG_IN);
    fake.handlers.set("log_in_inside", () => true);
    answerQueue(queueView({ waiting: [queued(1)], reopened: true }));
    render(<App />);
    fireEvent.change(await screen.findByLabelText("Another lecture link"), { target: { value: queued(2).link } });
    await screen.findByRole("checkbox", { name: TEACHER });
    act(() => list.pause({ kind: "notLoggedInInside", browser: null }));
    expect(screen.getByText(/You will log in to your lecture site/)).toBeTruthy();
    fake.handlers.set("check_link", () => USABLE_LINK);
    await pressButton("Log in");
    expect(await screen.findByText(/You are signed in to mediaserver\.unige\.ch/)).toBeTruthy();
    allow();
    await pressButton("Add");
    expect(calls("add_to_queue")).toHaveLength(1);
    expect(calls("log_in_inside")).toHaveLength(1);
  });

  it("says why the login window could not open, and stays", async () => {
    fake.handlers.set("log_in_inside", () => Promise.reject("the app's window is closed"));
    await pausedBy({ kind: "insideLoginExpired" });
    await pressButton("Log in");
    expect(screen.getByText("The app's window is closed.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Your login has expired" })).toBeTruthy();
  });

  it.each([1, 3])("goes on with %i after a browser's login was turned on in Settings", async (waiting) => {
    fake.handlers.set("browser_login", () => BROWSER_LOGIN_OFF);
    fake.handlers.set("use_browser_login", () => BROWSER_LOGIN_ON);
    fake.handlers.set("site_logins", () => ({ site: null, loggedIn: [] }));
    await pausedBy({ kind: "notLoggedInInside", browser: null }, waiting);
    await pressButton("The window does not work? Use a browser's login");
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Logins" }));
    fireEvent.click(await screen.findByRole("switch", { name: "Use a browser's login instead" }));
    await screen.findByRole("combobox", { name: "Browser" });
    goHome();
    expect(calls("start_queue")).toEqual([]);
    await pressButton("Try again");
    expect(calls("start_queue")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
  });

  it.each<JobFailure>([
    { kind: "appBound", ...DIA },
    { kind: "needsAccess", ...DIA },
  ])("goes on after another browser was picked in Settings: %j", async (failure) => {
    fake.handlers.set("browser_login", () => BROWSER_LOGIN_ON);
    fake.handlers.set("choose_browser", () => BROWSER_LOGIN_ON);
    fake.handlers.set("site_logins", () => ({ site: null, loggedIn: [] }));
    await pausedBy(failure, 3);
    await pressButton("Use another browser");
    fireEvent.change(await screen.findByRole("combobox", { name: "Browser" }), { target: { value: "firefox" } });
    await waitFor(() => expect(calls("choose_browser")).toEqual([{ id: "firefox" }]));
    goHome();
    await pressButton("Try again");
    expect(calls("start_queue")).toHaveLength(1);
  });

  it("goes on with every lecture after another folder was chosen in Settings", async () => {
    fake.handlers.set("general_settings", () => GENERAL);
    fake.handlers.set("choose_output_folder", () => ({ ...GENERAL, outputFolder: "~/Uni" }));
    await pausedBy({ kind: "folderUnusable", folder: GENERAL.outputFolder }, 3);
    await pressButton("Choose another folder");
    fireEvent.click(await screen.findByRole("button", { name: /^Change/ }));
    await waitFor(() => expect(calls("choose_output_folder")).toHaveLength(1));
    goHome();
    expect(calls("start_queue")).toEqual([]);
    await pressButton("Try again");
    expect(calls("start_queue")).toHaveLength(1);
    expect(screen.getByText(/^Lecture 1 of 3, /, { selector: ".status-top p" })).toBeTruthy();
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

  it("says plainly that no recording could be read at the link, with both ways on", async () => {
    answerQueue(queueView({ didNotWork: [skipped(1, { kind: "notFound", detail: "yt-dlp stopped: ERROR: HTTP Error 404: Not Found" })] }));
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "No recording could be read at this link" })).toBeTruthy();
    expect(screen.getByText(/^Check that the link opens the lecture, or try again later\. What happened: yt-dlp stopped/)).toBeTruthy();
    expect(waysOut()).toEqual(["Try again", OTHER]);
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

  it("is tried again once, however often the button is pressed", async () => {
    answerQueue(queueView({ didNotWork: [skipped(1, { kind: "notFound", detail: "the page is gone" })] }));
    fake.handlers.set("add_to_queue", () => new Promise(() => undefined));
    render(<App />);
    const again = await screen.findByRole("button", { name: "Try again" });
    fireEvent.click(again);
    fireEvent.click(again);
    expect(calls("add_to_queue")).toHaveLength(1);
  });
});
