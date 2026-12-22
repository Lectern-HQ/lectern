import { useEffect, useRef, useState } from "react";

import { sentence } from "../job/messages";

/** Work the user started that may fail or come too late. */
export interface Tries {
  /** Why the last try failed, as a sentence. */
  problem?: string;
  /** Ends the current tries: an answer that still comes does nothing. */
  end: () => void;
  /** Runs `work`; gives it a way to ask whether it still counts, and shows why it failed. */
  attempt: (work: (counts: () => boolean) => Promise<void>) => void;
}

/** What went wrong, and which try is the current one, so that an answer to an earlier one, or
 *  after the page is gone, does nothing. */
export function useTries(): Tries {
  const [problem, setProblem] = useState<string>();
  const current = useRef(0);
  const end = () => {
    current.current += 1;
    setProblem(undefined);
  };
  useEffect(
    () => () => {
      current.current += 1;
    },
    [],
  );
  const attempt: Tries["attempt"] = (work) => {
    const mine = current.current;
    const counts = () => current.current === mine;
    setProblem(undefined);
    work(counts).catch((reason: unknown) => counts() && setProblem(sentence(reason)));
  };
  return { problem, end, attempt };
}

/** Runs one piece of work at a time: asked again before it ends, as by a second press, it does
 *  nothing. */
export function useOnce(): (work: () => Promise<void>) => Promise<void> {
  const busy = useRef(false);
  return async (work) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await work();
    } finally {
      busy.current = false;
    }
  };
}
