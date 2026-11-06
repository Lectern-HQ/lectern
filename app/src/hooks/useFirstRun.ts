import { useState } from "react";

import type { BrowserChoice } from "../api/tauri";

/** Where the first run's screens start: the welcome, or the browser list when the user came
 *  back to it from the model step. */
export type FirstRunStart = "welcome" | "browser";

/** Whether the first run's screens show, and the way back to them from the model step. */
export interface FirstRun {
  /** Whether the welcome, browser and permission screens show now. */
  showing: boolean;
  /** Whether the user went through them in this session, so the model step is step 4. */
  done: boolean;
  /** Where they start. */
  start: FirstRunStart;
  /** Ends them; the model step follows if the model is missing. */
  finish: () => void;
  /** Goes back from the model step to the browser list. */
  back: () => void;
}

/** The first run, shown when Rust has no browser chosen (`choice`; null outside the app,
 *  where there is none to choose) and until the user finishes it, even once the choice is
 *  saved in between. */
export function useFirstRun(choice: BrowserChoice | null | undefined): FirstRun {
  const [started, setStarted] = useState(false);
  const [done, setDone] = useState(false);
  const [reopened, setReopened] = useState(false);
  // Remembered, since Rust's answer to the choice has `chosen` set before the permission step.
  if (choice?.chosen === null && !started) setStarted(true);
  return {
    showing: Boolean(choice) && ((started && !done) || reopened),
    done,
    start: reopened ? "browser" : "welcome",
    finish: () => {
      setDone(true);
      setReopened(false);
    },
    back: () => setReopened(true),
  };
}
