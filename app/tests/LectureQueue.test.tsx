import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import { HISTORY_ROWS, LINK, queued, skipped, WILL_LOG_IN } from "./answers";
import { answerQueue, list } from "./fakeQueue";
import { calls, fake, invoke } from "./fakeTauri";
import { answerLicence } from "./licenceFake";
import { allow, press, TEACHER } from "./navigate";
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

/** `count` lectures, from number 1 on. */
const lectures = (count: number) => Array.from({ length: count }, (_, i) => queued(i + 1));

/** Opens the app while the first of `count` lectures runs. */
async function openRunning(count: number) {
  answerQueue(queueView({ waiting: lectures(count) }));
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Go on" }));
  await screen.findByRole("button", { name: "Stop" });
}

/** The links under the heading `title`, as shown; none without it. */
function rowsOf(title: string): (string | null)[] {
  const section = screen.queryByRole("region", { name: title });
  return section ? within(section).getAllByRole("listitem").map((row) => row.textContent) : [];
}

/** Pastes one more link and waits for the tick that the teacher allows it. */
async function pasteAnother(link = LINK) {
  fireEvent.change(screen.getByLabelText("Another lecture link"), { target: { value: link } });
  await screen.findByRole("checkbox", { name: TEACHER });
}

describe("adding a lecture while another runs", () => {
  it("goes through the same form and tick, joins the end, and leaves the field ready for the next", async () => {
    await openRunning(1);
    await pasteAnother();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByText(/can only start if your teacher allows it/)).toBeTruthy();
    expect(calls("add_to_queue")).toEqual([]);
    allow();
    press(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(rowsOf("Next")).toEqual(["mediaserver.unige.ch/play/311754"]));
    expect(calls("add_to_queue")).toEqual([{ link: LINK, language: "en", teacherAllows: true }]);
    const field = screen.getByLabelText("Another lecture link") as HTMLInputElement;
    await waitFor(() => expect(field.value).toBe(""));
    expect(document.activeElement).toBe(field);
    expect(screen.getByText(/^Lecture 1 of 2, /, { selector: ".status-top p" })).toBeTruthy();
  });

  it("asks for the first login under the running lecture, whose title stays the page's", async () => {
    await openRunning(1);
    fake.handlers.set("check_link", () => WILL_LOG_IN);
    await pasteAnother();
    allow();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByRole("heading", { level: 2, name: "Log in to your lecture site" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("keeps what is typed when the running lecture ends", async () => {
    await openRunning(1);
    await pasteAnother();
    const field = screen.getByLabelText("Another lecture link");
    act(() => list.finish());
    expect(screen.getByLabelText("Another lecture link")).toBe(field);
    expect((field as HTMLInputElement).value).toBe(LINK);
  });

  it("starts nothing by itself while the list waits for the user", async () => {
    answerQueue(queueView({ waiting: lectures(1), reopened: true }));
    render(<App />);
    await screen.findByRole("button", { name: "Go on" });
    await pasteAnother();
    allow();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(rowsOf("Next")).toHaveLength(2));
    expect(calls("start_queue")).toEqual([]);
  });
});

describe("adding a lecture just as the list pauses", () => {
  it.each(["before", "after"])("does not try the paused lecture again when it paused %s the add", async (order) => {
    await openRunning(1);
    await pasteAnother();
    allow();
    const add = fake.handlers.get("add_to_queue")!;
    const pause = () => list.pause({ kind: "insideLoginExpired" });
    fake.handlers.set("add_to_queue", (args) => {
      if (order === "before") pause();
      const starts = add(args);
      if (order === "after") pause();
      return starts;
    });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add" })));
    expect(screen.getByRole("heading", { name: "Your login has expired" })).toBeTruthy();
    expect(rowsOf("Next")).toHaveLength(2);
    expect(calls("start_queue")).toHaveLength(1);
  });
});

describe("the field for one more lecture after the list ended", () => {
  /** Presses Add on a link that needs a login, so the step for it shows under the lecture that runs. */
  async function askToLogIn() {
    fake.handlers.set("check_link", () => WILL_LOG_IN);
    await pasteAnother();
    allow();
    press(screen.getByRole("button", { name: "Add" }));
  }

  it("stays when its text is cleared, and is not there if nothing was typed", async () => {
    await openRunning(2);
    await pasteAnother();
    act(() => list.pause({ kind: "diskFull" }));
    fireEvent.change(screen.getByLabelText("Another lecture link"), { target: { value: "" } });
    expect(screen.getByLabelText("Another lecture link")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("button", { name: "Stop" });
    act(() => list.pause({ kind: "diskFull" }));
    expect(screen.queryByLabelText("Another lecture link")).toBeNull();
  });

  it("is back with the focus, and the finished list gone, from the login for a link", async () => {
    await openRunning(1);
    await askToLogIn();
    act(() => list.finish());
    press(screen.getByRole("button", { name: "Paste another link" }));
    const field = await screen.findByLabelText("Lecture link");
    expect(document.activeElement).toBe(field);
    expect(calls("clear_queue")).toHaveLength(1);
    expect(screen.queryByText("Your transcript is ready")).toBeNull();
  });

  it("is back from it with every lecture that still waits kept", async () => {
    await openRunning(3);
    await askToLogIn();
    act(() => list.pause({ kind: "diskFull" }));
    press(screen.getByRole("button", { name: "Paste another link" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Another lecture link"));
    expect(calls("clear_queue")).toEqual([]);
    expect(rowsOf("Next")).toHaveLength(3);
  });
});

describe("what a screen reader is told", () => {
  /** The lines screen readers say as they change, those of the page's own lists aside. */
  const said = () => [...document.querySelectorAll("p.sr-only[role=status]")].map((line) => line.textContent).filter(Boolean);

  it("is that the lectures are done, by a region that was there before", async () => {
    await openRunning(2);
    const region = document.querySelector("p.sr-only[role=status]:empty");
    expect(region).toBeTruthy();
    act(() => list.finish({ title: "Algebra" }));
    expect(region?.textContent).toBe("");
    act(() => list.finish());
    expect(region?.textContent).toBe("2 transcripts are ready");
    expect(region?.isConnected).toBe(true);
    expect(said()).toEqual(["2 transcripts are ready"]);
  });

  it("names the one lecture that is done", async () => {
    await openRunning(1);
    act(() => list.finish({ title: "Algebra" }));
    expect(said()).toEqual(["Algebra. Your transcript is ready"]);
  });

  it("is that lectures wait, or that none worked, once and not as an alert too", async () => {
    await openRunning(2);
    act(() => list.pause({ kind: "cancelled" }));
    expect(said()).toEqual(["2 lectures are waiting"]);
    act(() => list.show(queueView({ didNotWork: [skipped(1), skipped(2)] })));
    expect(said()).toEqual(["None of the 2 lectures worked"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is a problem as an alert only", async () => {
    await openRunning(1);
    act(() => list.pause({ kind: "diskFull" }));
    expect(screen.getByRole("alert").textContent).toContain("Your disk is full");
    expect(said()).toEqual([]);
  });
});

describe("the list while it runs", () => {
  it("goes on after a lecture that did not work, and says why in one line", async () => {
    await openRunning(3);
    act(() => list.skip({ kind: "protectedStream" }));
    expect(screen.getByText(/^Lecture 2 of 3, /, { selector: ".status-top p" })).toBeTruthy();
    expect(rowsOf("Next")).toEqual(["mediaserver.unige.ch/play/3"]);
    expect(rowsOf("Did not work")).toEqual([
      "mediaserver.unige.ch/play/1The site protects this recording against downloading.",
    ]);
    expect(document.body.innerHTML).not.toContain("SECRET");
  });

  it("removes a waiting lecture, and the focus stays in the list, then goes to the top", async () => {
    await openRunning(3);
    press(screen.getByRole("button", { name: "Remove mediaserver.unige.ch/play/2" }));
    expect(calls("remove_from_queue")).toEqual([{ id: 2 }]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Next" })));
    press(screen.getByRole("button", { name: "Remove mediaserver.unige.ch/play/3" }));
    await waitFor(() => expect(document.activeElement?.className).toBe("home-status"));
  });

  it("says why a change was refused, and why the saved list is out of date", async () => {
    await openRunning(2);
    fake.handlers.set("remove_from_queue", () => Promise.reject("the list could not be saved: busy"));
    fireEvent.click(screen.getByRole("button", { name: "Remove mediaserver.unige.ch/play/2" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The list could not be saved: busy.");
    act(() => list.show(queueView({ waiting: lectures(2), running: true, saveError: "the disk is full" })));
    expect(screen.getByText("The disk is full.")).toBeTruthy();
  });

  it("offers to stop this lecture alone, or all of them", async () => {
    await openRunning(4);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(screen.getByRole("alertdialog").textContent).toContain("The 3 lectures waiting can still go on.");
    fireEvent.click(screen.getByRole("button", { name: "Stop this one" }));
    expect(calls("stop_lecture")).toEqual([{ id: 1 }]);
    expect(calls("cancel_job")).toEqual([]);
    await waitFor(() => expect(rowsOf("Next")).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop all 3" }));
    expect(await screen.findByRole("heading", { name: "3 lectures are waiting" })).toBeTruthy();
    expect(screen.getByText(/^You stopped the list\./)).toBeTruthy();
    expect(rowsOf("Next")).toHaveLength(3);
  });

  it("closes the question about a lecture that ends meanwhile, and stops nothing", async () => {
    await openRunning(2);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    act(() => list.finish());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByText(/^Lecture 2 of 2, /, { selector: ".status-top p" })).toBeTruthy();
    expect([...calls("stop_lecture"), ...calls("cancel_job")]).toEqual([]);
  });

  it("says that a quit keeps every link", async () => {
    await openRunning(4);
    act(() => fake.sendQuitRequest());
    expect(screen.getByRole("alertdialog").textContent).toContain("It keeps all 4 links");
  });
});

describe("the list after it ran", () => {
  it("lists the new transcripts in yellow, read from Rust again once each is done", async () => {
    await openRunning(2);
    const made = { id: 101, title: "Lecture 1", language: "en", date: "2026-10-14", duration: 2880 };
    fake.handlers.set("history_rows", () => [made, ...HISTORY_ROWS]);
    act(() => list.finish());
    const title = await screen.findByRole("button", { name: "Lecture 1" });
    expect(title.querySelector("mark")).toBeTruthy();
    expect(screen.getByRole("button", { name: HISTORY_ROWS[0].title }).querySelector("mark")).toBeNull();
    act(() => list.finish());
    expect(screen.getByRole("heading", { name: "2 transcripts are ready" })).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Transcribe another" }));
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
    expect(document.querySelector("mark")).toBeNull();
  });

  it("says when none worked, with the reason of each", async () => {
    await openRunning(2);
    act(() => list.skip({ kind: "protectedStream" }));
    act(() => list.skip({ kind: "unsupportedSite" }));
    expect(screen.getByRole("heading", { name: "None of the 2 lectures worked" })).toBeTruthy();
    expect(rowsOf("Did not work")).toHaveLength(2);
  });
});

describe("the app opened again", () => {
  it("starts nothing, and goes on or clears the list when the user says so", async () => {
    answerQueue(queueView({ waiting: lectures(4), reopened: true }));
    render(<App />);
    expect(await screen.findByRole("heading", { name: "4 lectures are waiting" })).toBeTruthy();
    expect(screen.getByText("You quit before they were done. Nothing starts until you say so.")).toBeTruthy();
    expect(rowsOf("Next")).toHaveLength(4);
    expect(calls("start_queue")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Clear the list" }));
    expect(await screen.findByRole("heading", { name: "Paste a lecture link" })).toBeTruthy();
  });
});
