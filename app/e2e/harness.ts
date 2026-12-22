/**
 * The page the end-to-end tests open (`e2e/index.html`): the app, with the Rust side
 * answered by `tests/fakeRust.ts` through Tauri's `mockIPC`. The answers come from the test
 * before the page loads (`e2e/app.ts`); a held command runs until the test ends it.
 */

import { mockIPC } from "@tauri-apps/api/mocks";

import type { QueueView } from "../src/api/tauri";
import { answerQueue, list } from "../tests/fakeQueue";
import { answer, fake } from "../tests/fakeRust";
import { viewAt } from "../tests/jobViews";
import { queueView } from "../tests/queueViews";

/** What a test reaches in the page through `page.evaluate`. */
export interface Harness {
  /** The fake Rust side: its answers and the channels to send on. */
  fake: typeof fake;
  /** Every command the window called, with its arguments as Rust would get them. */
  calls: [string, unknown][];
  /** Answers `command` with a promise that waits for `finish` or `fail`. */
  hold: (command: string) => void;
  /** Ends the held `command` with `value`, as Rust does when it is done. */
  finish: (command: string, value: unknown) => void;
  /** Ends the held `command` with `reason`, as Rust does when it fails. */
  fail: (command: string, reason: unknown) => void;
  /** What a test does with the list of lectures (`tests/fakeQueue.ts`). */
  list: typeof list;
  /** The job states the interface tests use (`tests/jobViews.ts`); they read `app/shared`,
   *  which only the page's bundler loads. */
  viewAt: typeof viewAt;
}

declare global {
  interface Window {
    /** The answers the test gave, by command, set before the page loads: for `watch_queue`,
     *  what the list of lectures has at the start. */
    answers: Record<string, unknown> & { watch_queue?: Partial<QueueView> };
    /** The commands the test holds from the start, set before the page loads. */
    held: string[];
    /** The commands Rust refuses from the start, with the reason, set before the page loads. */
    refusals: Record<string, unknown>;
    /** The test's way into the page. */
    e2e: Harness;
  }
}

/** How to end each held command that is running. */
const ends = new Map<string, { resolve: (value: unknown) => void; reject: (reason: unknown) => void }>();

/** The calls so far, in order. */
const calls: [string, unknown][] = [];

/** Answers `command` with a promise kept in `ends`. */
function hold(command: string) {
  fake.handlers.set(command, () => new Promise((resolve, reject) => ends.set(command, { resolve, reject })));
}

const { watch_queue: first, ...answers } = window.answers;
answerQueue(queueView(first));
for (const [command, value] of Object.entries(answers)) fake.handlers.set(command, () => value);
for (const [command, reason] of Object.entries(window.refusals)) fake.handlers.set(command, () => Promise.reject(reason));
window.held.forEach(hold);
window.e2e = {
  fake,
  calls,
  hold,
  finish: (command, value) => ends.get(command)?.resolve(value),
  fail: (command, reason) => ends.get(command)?.reject(reason),
  list,
  viewAt,
};
mockIPC((command, args) => {
  // A channel becomes the text Tauri sends in its place.
  calls.push([command, JSON.parse(JSON.stringify(args ?? {}))]);
  // The window passes every command its arguments as an object (src/api/tauri.ts).
  return answer(command, args as Record<string, unknown>);
});
// After mockIPC, so the app's first calls and channels already go to the fake.
await import("../src/main");
