/** The calls for the list of lectures. */

import { invoke } from "@tauri-apps/api/core";

import type { JobFailure } from "../job/failures";
import type { LanguageCode } from "../job/languages";
import type { JobView } from "../job/view";
import { invokeStreaming } from "./streaming";

/** One lecture of the list (`Entry` in `queue/state.rs`). */
export interface QueuedLecture {
  /** Its number, to stop or remove it. */
  id: number;
  /** The lecture's link. It can hold a private token: show it, never log or save it. */
  link: string;
  /** The transcript's language. */
  language: LanguageCode;
  /** The user's answer, when it was added, that the teacher allows downloading it. */
  teacherAllows: boolean;
}

/** A lecture that was skipped, and why (`Skipped` in `queue/state.rs`). */
export interface SkippedLecture extends QueuedLecture {
  /** Why it did not work. */
  failure: JobFailure;
}

/** A lecture of the list whose transcript is saved (`Done` in `queue/state.rs`). */
export interface DoneLecture {
  /** Its number in the list. */
  id: number;
  /** The lecture's page: its link without what can hold a private token. */
  page: string;
  /** The lecture's title from the site. */
  title: string;
  /** The folder it was saved in, as shown to the user (`~/Documents/...`). */
  folder: string;
  /** The transcript's id in the list of lectures, to open it. */
  historyId: number;
  /** What did not work after the transcript was saved. */
  warnings: string[];
}

/** The whole list of lectures, as Rust sends it each time it changes (`QueueView` in `queue/state.rs`). */
export interface QueueView {
  /** Whether the list runs. */
  running: boolean;
  /** Whether the lectures waiting are those of the last time the app was open, not started since. */
  reopened: boolean;
  /** The lectures not done yet, in order; the one being transcribed is the first. */
  waiting: QueuedLecture[];
  /** The lecture being transcribed and its job's state, or null. */
  current: { id: number; job: JobView } | null;
  /** Why the list stopped before its first lecture, `cancelled` when the user stopped all of it, or
   *  null: it was not started yet, or that lecture was removed since. */
  pausedBy: JobFailure | null;
  /** The lectures skipped since the app opened or the list was cleared, or the only one, once the
   *  user stopped it. */
  didNotWork: SkippedLecture[];
  /** The lectures done since the app opened or the list was cleared. */
  done: DoneLecture[];
  /** Why the list saved on disk is not up to date, or null. */
  saveError: string | null;
}

/** Calls `onQueue` with the list of lectures now and each time it changes. Called once, at start. */
export function watchQueue(onQueue: (queue: QueueView) => void): Promise<void> {
  return invokeStreaming<void, QueueView>("watch_queue", {}, "onQueue", onQueue);
}

/** Adds a lecture at the end of the list and saves it. Starts nothing: resolves to whether to call
 *  `startQueue` for it, which is not while the list runs or waits for the user. Wait for each add
 *  before the next one: the order they arrive in is the order they run in. Rejects with the
 *  reason: an unusable link, no permission from the teacher, or a list that could not be saved. */
export function addToQueue(link: string, language: LanguageCode, teacherAllows: boolean): Promise<boolean> {
  return invoke("add_to_queue", { link, language, teacherAllows });
}

/** Removes lecture `id`, waiting or skipped, and its link. Rejects with the reason, also for the one being transcribed. */
export function removeFromQueue(id: number): Promise<void> {
  return invoke("remove_from_queue", { id });
}

/** Empties the list and deletes every link. Rejects with the reason, also while the list runs. */
export function clearQueue(): Promise<void> {
  return invoke("clear_queue");
}

/** Transcribes the list from its first lecture, also to go on after a pause. Does nothing while it
 *  runs. Resolves when it ends, or pauses, also when it could not start: `watchQueue` says why. */
export function startQueue(): Promise<void> {
  return invoke("start_queue");
}

/** Stops lecture `id` if it is the one being transcribed; it leaves the list and the rest go on.
 *  `cancelJob` stops the whole list. */
export function stopLecture(id: number): Promise<void> {
  return invoke("stop_lecture", { id });
}
