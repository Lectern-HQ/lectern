/** The Rust side's list of lectures as the window sees it, for the interface and end-to-end tests:
 *  the commands change it and it is sent after each change, as `queue/mod.rs` does. How a lecture
 *  ends is the test's to say. */

import type { DoneLecture, QueueView, QueuedLecture } from "../src/api/tauri";
import type { JobFailure } from "../src/job/failures";
import type { LanguageCode } from "../src/job/languages";
import type { JobView } from "../src/job/view";
import { doneLecture } from "./answers";
import { fake } from "./fakeRust";
import { queueView } from "./queueViews";

/** The list as it stands. */
let view = queueView();
/** The number of the next lecture. */
let nextId = 1;
/** Answers `start_queue` once the list ends. */
let ended = () => {};

/** Changes the list, and sends it. */
function change(next: Partial<QueueView>) {
  view = { ...view, ...next };
  fake.sendQueue(view);
}

/** Goes on with `waiting`, or ends once none waits. */
function goOn(waiting: QueuedLecture[], next: Partial<QueueView> = {}) {
  const running = waiting.length > 0;
  change({ ...next, waiting, running, current: queueView({ running, waiting }).current });
  if (!running) ended();
}

/** Stops the list before its first lecture because of `pausedBy`. */
function pause(pausedBy: JobFailure) {
  change({ pausedBy, running: false, current: null });
  ended();
}

/** Stops the running lecture `first`: the only one can be tried again, and the rest go on without it. */
function stop(first: QueuedLecture) {
  const { waiting, done, didNotWork } = view;
  const isOnly = waiting.length + done.length + didNotWork.length === 1;
  const stopped = { ...first, failure: { kind: "cancelled", filesDeleted: true } as const };
  goOn(waiting.slice(1), isOnly ? { didNotWork: [stopped] } : {});
}

/** `start_queue`: runs until the list ends. */
function start(): Promise<void> | void {
  if (view.running) return;
  goOn(view.waiting, { pausedBy: null, reopened: false });
  return new Promise((resolve) => (ended = resolve));
}

/** What a test does with the list. */
export const list = {
  /** Sends the running lecture's `job`. */
  sendJob: (job: JobView) => change({ current: { id: view.waiting[0].id, job } }),
  /** The running lecture is done; `change` says how its transcript differs from `doneLecture`. */
  finish: (made: Partial<DoneLecture> = {}) => {
    const [first, ...rest] = view.waiting;
    goOn(rest, { done: [...view.done, { ...doneLecture(first.id), ...made }] });
  },
  /** The running lecture has a problem of its own: it is skipped, and the rest go on. */
  skip: (failure: JobFailure) => {
    const [first, ...rest] = view.waiting;
    goOn(rest, { didNotWork: [...view.didNotWork, { ...first, failure }] });
  },
  /** The running lecture has a problem all of them would have: the list stops before it. */
  pause,
  /** Shows the list as `next`. */
  show: (next: QueueView) => {
    nextId = 1 + Math.max(0, ...[...next.waiting, ...next.done, ...next.didNotWork].map(({ id }) => id));
    change(next);
  },
};

/** Answers the list's commands, from the list `first` on. */
export function answerQueue(first: QueueView = queueView()) {
  fake.sendQueue = () => {};
  list.show(first);
  const answers: Record<string, (args: Record<string, unknown>) => unknown> = {
    watch_queue: () => change({}),
    add_to_queue: ({ link, language, teacherAllows }) => {
      const starts = !view.running && view.waiting.length === 0;
      change({
        waiting: [
          ...view.waiting,
          { id: nextId++, link: String(link), language: language as LanguageCode, teacherAllows: teacherAllows === true },
        ],
      });
      return starts;
    },
    start_queue: start,
    remove_from_queue: ({ id }) =>
      change({
        waiting: view.waiting.filter((lecture) => lecture.id !== id),
        didNotWork: view.didNotWork.filter((lecture) => lecture.id !== id),
        pausedBy: view.waiting[0]?.id === id ? null : view.pausedBy,
      }),
    clear_queue: () => change(queueView()),
    stop_lecture: ({ id }) => view.waiting[0]?.id === id && stop(view.waiting[0]),
    cancel_job: () => view.running && pause({ kind: "cancelled", filesDeleted: true }),
  };
  for (const [command, answer] of Object.entries(answers)) fake.handlers.set(command, answer);
}
