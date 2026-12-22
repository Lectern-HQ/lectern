import { useSyncExternalStore } from "react";

import type { QueueView } from "../api/tauri";
import type { JobView } from "../job/view";

/** The running lecture's job, kept apart from the list: its measures arrive many times a second,
 *  and only what shows them is drawn again. */
export interface LiveJob {
  /** The lecture being transcribed and its job, as Rust sent them last. */
  read: () => QueueView["current"];
  /** Takes what Rust sent, and tells who listens. */
  send: (current: QueueView["current"]) => void;
  /** Calls `listener` after each `send`, until the function it returns is called. */
  listen: (listener: () => void) => () => void;
}

/** A place for the running lecture's job. */
export function createLiveJob(): LiveJob {
  let current: QueueView["current"] = null;
  const listeners = new Set<() => void>();
  return {
    read: () => current,
    send: (next) => {
      current = next;
      listeners.forEach((listener) => listener());
    },
    listen: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** The job of lecture `id` as it goes on; undefined until Rust sends it. */
export function useLiveJob({ listen, read }: LiveJob, id: number): JobView | undefined {
  const current = useSyncExternalStore(listen, read);
  return current?.id === id ? current.job : undefined;
}
