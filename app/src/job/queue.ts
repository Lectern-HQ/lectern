/**
 * What the home page says about the list of lectures Rust sends (`QueueView`). One lecture is a
 * list of one. Plain functions: which lecture runs, waits or stops is Rust's to say.
 */

import type { DoneLecture, QueueView, QueuedLecture } from "../api/tauri";
import type { JobFailure } from "./failures";
import { phrase, sentence } from "./messages";

/** The list without the running lecture's job, whose measures change all the time. */
export type LectureQueue = Omit<QueueView, "current">;

/** An empty list, until Rust sends its own. */
export const EMPTY_QUEUE: LectureQueue = {
  running: false,
  reopened: false,
  waiting: [],
  pausedBy: null,
  didNotWork: [],
  done: [],
  saveError: null,
};

/** What the top of the home page is about. */
export type Top =
  | {
      /** Nothing: the page is the link form. */
      kind: "form";
    }
  | {
      /** A lecture is being transcribed. */
      kind: "running";
      /** That lecture. */
      lecture: QueuedLecture;
      /** Its place among all of `count`. */
      number: number;
      /** How many lectures the list has, with those done or skipped. */
      count: number;
    }
  | {
      /** A lecture did not work, and nothing goes on without the user. */
      kind: "problem";
      /** That lecture. */
      lecture: QueuedLecture;
      /** Why. */
      failure: JobFailure;
      /** How many lectures wait, this one included; none when it was skipped. */
      waiting: number;
    }
  | {
      /** Lectures wait for the user to go on. */
      kind: "waiting";
      /** How many. */
      count: number;
      /** Why they wait: the app was closed, the user stopped them, or what stopped them is gone. */
      why: "reopened" | "stopped" | "paused";
    }
  | {
      /** The one lecture is done. */
      kind: "ready";
      /** That lecture. */
      lecture: DoneLecture;
    }
  | {
      /** Several lectures are done. */
      kind: "allReady";
      /** Those lectures. */
      lectures: readonly DoneLecture[];
    }
  | {
      /** Several lectures were tried and none worked. */
      kind: "noneWorked";
      /** How many. */
      count: number;
    };

/** What the top of the home page is about while the list is `queue`; `starting` from the moment
 *  the user starts it until Rust says it runs. */
export function topOf(queue: LectureQueue, starting: boolean): Top {
  const { waiting, done, didNotWork } = queue;
  const [first] = waiting;
  if (first && (queue.running || starting)) {
    const number = done.length + didNotWork.length + 1;
    return { kind: "running", lecture: first, number, count: number - 1 + waiting.length };
  }
  if (first) return stoppedTop(queue, first);
  if (done.length > 1) return { kind: "allReady", lectures: done };
  if (done.length === 1) return { kind: "ready", lecture: done[0] };
  if (didNotWork.length > 1) return { kind: "noneWorked", count: didNotWork.length };
  if (didNotWork.length === 0) return { kind: "form" };
  const [lecture] = didNotWork;
  return { kind: "problem", lecture, failure: lecture.failure, waiting: 0 };
}

/** The top while lectures wait, from `first` on, and the list does not run. */
function stoppedTop({ waiting, pausedBy, reopened }: LectureQueue, first: QueuedLecture): Top {
  const count = waiting.length;
  if (!pausedBy) return { kind: "waiting", count, why: reopened ? "reopened" : "paused" };
  if (pausedBy.kind === "cancelled") return { kind: "waiting", count, why: "stopped" };
  // The page is the model's download while it is missing, so here it is back.
  if (pausedBy.kind === "modelMissing") return { kind: "waiting", count, why: "paused" };
  return { kind: "problem", lecture: first, failure: pausedBy, waiting: count };
}

/** What tells one problem from another: its lecture and why it stopped. Undefined when `top` is
 *  about none. */
export function problemId(top: Top): string | undefined {
  return top.kind === "problem" ? `${top.lecture.id} ${top.failure.kind}` : undefined;
}

/** The line that says `count` transcripts are ready. */
export function readyLine(count: number): string {
  return count === 1 ? "Your transcript is ready" : `${count} transcripts are ready`;
}

/** What `top` says once no lecture runs any more, as its title and for a screen reader. Empty while
 *  one runs, whose steps are told, and for a problem, which is an alert. */
export function endedLine(top: Top): string {
  switch (top.kind) {
    case "ready":
      return `${top.lecture.title}. ${readyLine(1)}`;
    case "allReady":
      return readyLine(top.lectures.length);
    case "noneWorked":
      return `None of the ${top.count} lectures worked`;
    case "waiting":
      return waitingWords(top.count, top.why).title;
    default:
      return "";
  }
}

/** The lectures listed under "Next": those after the running one, or all that wait, unless the one
 *  the page is about is the only one. */
export function nextLectures({ waiting }: LectureQueue, top: Top): readonly QueuedLecture[] {
  if (top.kind === "running") return waiting.slice(1);
  return top.kind === "problem" && top.waiting === 1 ? [] : waiting;
}

/** Whether transcript `historyId` is all the list was about: once it is read or deleted, nothing is
 *  left to say about the list. */
export function isAll(queue: LectureQueue, historyId: number): boolean {
  const top = topOf(queue, false);
  return top.kind === "ready" && top.lecture.historyId === historyId && queue.didNotWork.length === 0;
}

/** The transcripts to mark as new in the user's lectures: those a list of several has made. */
export function newTranscripts({ waiting, done, didNotWork }: LectureQueue): ReadonlySet<number> {
  const several = waiting.length + done.length + didNotWork.length > 1;
  return new Set(several ? done.map(({ historyId }) => historyId) : []);
}

/** The line under a running lecture's title: its place, the step with its `detail`, and that the
 *  computer stays awake. */
export function runningLine(stage: string, detail: string | undefined, number: number, count: number): string {
  if (count === 1) {
    const step = detail === undefined ? stage : `${stage}, ${lowerFirst(detail)}`;
    return `${step}. Your computer stays awake, and you can keep using it.`;
  }
  const place = `Lecture ${number} of ${count}`;
  const step = detail === undefined ? `${place}, ${lowerFirst(stage)}` : `${place}. ${stage}, ${lowerFirst(detail)}`;
  return `${step}. Your computer stays awake until all of them are done.`;
}

/** `words` to go on a sentence with. */
function lowerFirst(words: string): string {
  return words.charAt(0).toLowerCase() + words.slice(1);
}

/** The title and the explanation while `count` lectures wait for the user. */
export function waitingWords(count: number, why: Extract<Top, { kind: "waiting" }>["why"]) {
  const one = count === 1;
  const because = {
    reopened: `You quit before ${one ? "it was" : "they were"} done. `,
    stopped: "You stopped the list. ",
    paused: "",
  }[why];
  return {
    title: one ? "1 lecture is waiting" : `${count} lectures are waiting`,
    body: `${because}Nothing starts until you say so.`,
  };
}

/** What stopping does while `count` lectures wait, the running one included. */
export function stopWords(count: number): string {
  if (count === 1) return phrase("stopDiscards");
  const rest = count === 2 ? "The lecture waiting" : `The ${count - 1} lectures waiting`;
  return `${phrase("stopOneDiscards")} ${rest} can still go on.`;
}

/** What quitting does while `count` lectures wait, the running one included: Rust keeps each
 *  link until its lecture is done. */
export function quitWords(count: number): string {
  const kept = count === 1 ? "the link" : count === 2 ? "both links" : `all ${count} links`;
  const stops = phrase(count === 1 ? "stopDiscards" : "stopOneDiscards");
  return `${stops} It keeps ${kept}, so you can go on next time you open it.`;
}

/** Where `lectures` were saved: the folder, when it is the same for all. */
export function savedWords(lectures: readonly DoneLecture[]): string {
  const [{ folder }] = lectures;
  const place = lectures.every((lecture) => lecture.folder === folder) ? ` in ${shownFolder(folder)}` : "";
  return `Saved${place} as text and subtitles.`;
}

/** `~/Documents/Lectern` as `Documents/Lectern`. */
export function shownFolder(folder: string): string {
  return folder.replace(/^~[\\/]/, "");
}

/** What did not work after `lectures` were saved, a sentence each, naming the lecture when there
 *  are several. */
export function warningsOf(lectures: readonly DoneLecture[]): string[] {
  return lectures.flatMap(({ title, warnings }) =>
    warnings.map((warning) => (lectures.length > 1 ? `${title}: ${sentence(warning)}` : sentence(warning))),
  );
}
