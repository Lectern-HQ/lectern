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

/** The first run, shown until a browser is chosen (`choice` from Rust; null outside the app,
 *  where there is none to choose). */
export function useFirstRun(choice: BrowserChoice | null | undefined): FirstRun {
  const [done, setDone] = useState(false);
  const [reopened, setReopened] = useState(false);
  return {
    showing: Boolean(choice) && ((choice?.chosen === null && !done) || reopened),
    done,
    start: reopened ? "browser" : "welcome",
    finish: () => {
      setDone(true);
      setReopened(false);
    },
    back: () => setReopened(true),
  };
}
