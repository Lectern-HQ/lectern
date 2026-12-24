import { describe, expect, it } from "vitest";

import type { DoneLecture } from "../src/api/tauri";
import {
  EMPTY_QUEUE,
  newTranscripts,
  nextLectures,
  quitWords,
  runningLine,
  savedWords,
  stopWords,
  topOf,
  waitingWords,
  warningsOf,
} from "../src/job/queue";
import { shownFolder } from "../src/job/units";
import { doneLecture, queued, skipped } from "./answers";

/** The top for `queue`, not being started. */
const top = (queue: Partial<typeof EMPTY_QUEUE>, starting = false) => topOf({ ...EMPTY_QUEUE, ...queue }, starting);

describe("what the top of the home page is about", () => {
  it("is the form without lectures, and the running lecture with its place among all", () => {
    expect(top({})).toEqual({ kind: "form" });
    expect(top({ running: true })).toEqual({ kind: "form" });
    expect(top({ running: true, waiting: [queued(3), queued(4)], done: [doneLecture(1)], didNotWork: [skipped(2)] })).toEqual({
      kind: "running",
      lecture: queued(3),
      number: 3,
      count: 4,
    });
  });

  it("is the running lecture from the press on, before Rust says it runs", () => {
    expect(top({ waiting: [queued(1)] }, true).kind).toBe("running");
    expect(top({ waiting: [queued(1)] }).kind).toBe("waiting");
  });

  it("is what stopped the first lecture, or the one lecture that was skipped", () => {
    expect(top({ waiting: [queued(1), queued(2)], pausedBy: { kind: "diskFull" } })).toEqual({
      kind: "problem",
      lecture: queued(1),
      failure: { kind: "diskFull" },
      waiting: 2,
    });
    expect(top({ didNotWork: [skipped(1)] })).toMatchObject({ kind: "problem", failure: { kind: "protectedStream" }, waiting: 0 });
    const stopped = { ...queued(1), failure: { kind: "cancelled" } } as const;
    expect(top({ didNotWork: [stopped] })).toMatchObject({ kind: "problem", failure: { kind: "cancelled" }, waiting: 0 });
  });

  it("asks to go on after a quit, after stopping several, and once what stopped the list is gone", () => {
    const waiting = [queued(1), queued(2)];
    expect(top({ waiting, reopened: true })).toEqual({ kind: "waiting", count: 2, why: "reopened" });
    expect(top({ waiting, pausedBy: { kind: "cancelled" } })).toEqual({ kind: "waiting", count: 2, why: "stopped" });
    expect(top({ waiting: [queued(1)], pausedBy: { kind: "cancelled" } })).toEqual({ kind: "waiting", count: 1, why: "stopped" });
    expect(top({ waiting, pausedBy: { kind: "modelMissing" } })).toEqual({ kind: "waiting", count: 2, why: "paused" });
    expect(top({ waiting })).toEqual({ kind: "waiting", count: 2, why: "paused" });
  });

  it("is what was made once nothing waits, whatever was skipped", () => {
    expect(top({ done: [doneLecture(1)], didNotWork: [skipped(2)] })).toEqual({ kind: "ready", lecture: doneLecture(1) });
    expect(top({ done: [doneLecture(1), doneLecture(2)] }).kind).toBe("allReady");
    expect(top({ didNotWork: [skipped(1), skipped(2)] })).toEqual({ kind: "noneWorked", count: 2 });
  });
});

describe("the lectures listed", () => {
  it("are those after the running one, or all that wait but the only one the page is about", () => {
    const next = (queue: Partial<typeof EMPTY_QUEUE>) => nextLectures({ ...EMPTY_QUEUE, ...queue }, top(queue)).map(({ id }) => id);
    const [one, two] = [queued(1), queued(2)];
    expect(next({ running: true, waiting: [one, two] })).toEqual([2]);
    expect(next({ waiting: [one, two], pausedBy: { kind: "diskFull" } })).toEqual([1, 2]);
    expect(next({ waiting: [one], pausedBy: { kind: "diskFull" } })).toEqual([]);
    expect(next({ waiting: [one], reopened: true })).toEqual([1]);
  });

  it("are marked as new only when a list of several made them", () => {
    const marked = (queue: Partial<typeof EMPTY_QUEUE>) => [...newTranscripts({ ...EMPTY_QUEUE, ...queue })];
    expect(marked({ done: [doneLecture(1)] })).toEqual([]);
    expect(marked({ done: [doneLecture(1)], waiting: [queued(2)] })).toEqual([doneLecture(1).historyId]);
  });
});

describe("the words about the list", () => {
  it("say the step, the lecture's place and that the computer stays awake", () => {
    expect(runningLine("Downloading", "212 MB of 466 MB", 1, 1)).toBe(
      "Downloading, 212 MB of 466 MB. Your computer stays awake, and you can keep using it.",
    );
    expect(runningLine("Transcribing", undefined, 1, 4)).toBe(
      "Lecture 1 of 4, transcribing. Your computer stays awake until all of them are done.",
    );
    expect(runningLine("Downloading", "186 MB of 466 MB", 2, 4)).toBe(
      "Lecture 2 of 4. Downloading, 186 MB of 466 MB. Your computer stays awake until all of them are done.",
    );
  });

  it("say why lectures wait only as far as it is known", () => {
    expect(waitingWords(4, "reopened")).toEqual({
      title: "4 lectures are waiting",
      body: "You quit before they were done. Nothing starts until you say so.",
    });
    expect(waitingWords(1, "reopened").body).toBe("You quit before it was done. Nothing starts until you say so.");
    expect(waitingWords(1, "paused")).toEqual({ title: "1 lecture is waiting", body: "Nothing starts until you say so." });
    expect(waitingWords(2, "stopped").body).toBe("You stopped the list. Nothing starts until you say so.");
  });

  it("say what stopping and quitting lose, and that a quit keeps every link", () => {
    expect(stopWords(1)).toBe("Lectern will stop now and delete the files it made so far.");
    expect(stopWords(4)).toBe("Lectern deletes what it made of this lecture so far. The 3 lectures waiting can still go on.");
    expect(stopWords(2)).toContain("The lecture waiting can still go on.");
    expect(quitWords(1)).toBe(
      "Lectern will stop now and delete the files it made so far. It keeps the link, so you can go on next time you open it.",
    );
    expect(quitWords(2)).toContain("It keeps both links");
    expect(quitWords(4)).toBe(
      "Lectern deletes what it made of this lecture so far. It keeps all 4 links, so you can go on next time you open it.",
    );
  });

  it("name the folder only when it is every lecture's, and the lecture of each warning when there are several", () => {
    const [one, two]: DoneLecture[] = [
      { ...doneLecture(1), warnings: ["the recording could not be kept"] },
      { ...doneLecture(2), folder: "~/Desktop" },
    ];
    expect(savedWords([one])).toBe("Saved in Documents/Lectern as text and subtitles.");
    expect(savedWords([one, two])).toBe("Saved as text and subtitles.");
    expect(shownFolder("~\\Documents\\Lectern")).toBe("Documents\\Lectern");
    expect(warningsOf([one])).toEqual(["The recording could not be kept."]);
    expect(warningsOf([one, two])).toEqual([`${one.title}: The recording could not be kept.`]);
  });
});
