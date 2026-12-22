import { useCallback, useRef, useState } from "react";

import {
  addToQueue,
  cancelJob,
  clearQueue,
  removeFromQueue,
  startQueue,
  stopLecture,
  watchQueue,
  type QueueView,
  type QueuedLecture,
} from "../api/tauri";
import type { LanguageCode } from "../job/languages";
import { sentence } from "../job/messages";
import { EMPTY_QUEUE, type LectureQueue } from "../job/queue";
import { createLiveJob, type LiveJob } from "./useLiveJob";
import { useOnce } from "./useTries";
import { useWatch } from "./useWatch";

/** The list of lectures as Rust has it, and what the user can do with it. One lecture is a list
 *  of one. */
export interface Lectures {
  /** The list, without the running lecture's job. */
  queue: LectureQueue;
  /** The running lecture's job. */
  live: LiveJob;
  /** Whether the user started the list and Rust did not say yet that it runs. */
  starting: boolean;
  /** Why the last change to the list was refused, as a sentence. */
  problem?: string;
  /** Adds a lecture, and starts the list unless it waits for the user. Rejects with Rust's
   *  reason if it was not added. */
  add: (link: string, language: LanguageCode, teacherAllows: boolean) => Promise<void>;
  /** Transcribes the list from its first lecture, also to go on after a pause. */
  go: () => void;
  /** Tries a skipped lecture again, at the end of the list. */
  again: (lecture: QueuedLecture) => void;
  /** Takes lecture `id` out of the list, with its link. */
  remove: (id: number) => void;
  /** Empties the list, with its links. */
  clear: () => void;
  /** Stops lecture `id`; the rest go on. */
  stopOne: (id: number) => void;
  /** Stops the list; the lectures not done stay in it. */
  stopAll: () => void;
}

/** The list Rust sends, set only when it changed, with its `latest` for work that waited, and the
 *  running job that comes with it. */
function useSentQueue(onRunning: () => void) {
  const [queue, setQueue] = useState(EMPTY_QUEUE);
  const [live] = useState(createLiveJob);
  const last = useRef("");
  const latest = useRef<LectureQueue>(EMPTY_QUEUE);
  const take = ({ current, ...list }: QueueView) => {
    const text = JSON.stringify(list);
    if (text !== last.current) {
      last.current = text;
      latest.current = list;
      setQueue(list);
      if (list.running) onRunning();
    }
    live.send(current);
  };
  useWatch(() => watchQueue(take));
  return { queue, live, latest };
}

/** Runs changes to the list; `problem` says why Rust refused the last one. */
function useChanges() {
  const [problem, setProblem] = useState<string>();
  const change = useCallback((work: Promise<void>) => {
    setProblem(undefined);
    work.catch((reason: unknown) => setProblem(sentence(reason)));
  }, []);
  return { problem, change };
}

/** The list of lectures, from when the window opens. */
export function useQueue(): Lectures {
  const [starting, setStarting] = useState(false);
  const { problem, change } = useChanges();
  const { queue, live, latest } = useSentQueue(() => setStarting(false));
  const once = useOnce();
  const go = () => {
    setStarting(true);
    change(startQueue().finally(() => setStarting(false)));
  };
  const add: Lectures["add"] = async (link, language, teacherAllows) => {
    // As it is now, not as it was drawn: a login may have come in between. A list that waits for
    // the user goes on only when they say so.
    const { running, waiting } = latest.current;
    const starts = running || waiting.length === 0;
    setStarting(starts);
    try {
      await addToQueue(link, language, teacherAllows);
    } catch (reason) {
      setStarting(false);
      throw reason;
    }
    if (starts) go();
  };
  const again = ({ id, link, language, teacherAllows }: QueuedLecture) =>
    change(once(() => add(link, language, teacherAllows).then(() => removeFromQueue(id))));
  return { queue, live, starting, problem, add, go, again, ...changesWith(change) };
}

/** The changes Rust makes at once, run with `change`. */
function changesWith(change: (work: Promise<void>) => void): Pick<Lectures, "remove" | "clear" | "stopOne" | "stopAll"> {
  return {
    remove: (id) => change(removeFromQueue(id)),
    clear: () => change(clearQueue()),
    stopOne: (id) => change(stopLecture(id)),
    stopAll: () => change(cancelJob()),
  };
}
