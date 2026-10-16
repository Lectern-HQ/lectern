import { useCallback, useEffect, useState } from "react";

import { quitApp, watchQuit } from "../api/tauri";

/** Whether the user asked to quit while work runs, and the two answers. */
export interface QuitRequest {
  /** Whether the question is shown. */
  asking: boolean;
  /** Quits: the running work stops and its files are removed. */
  quit: () => void;
  /** Keeps working; the question goes away. */
  keep: () => void;
}

/** Listens, once, for the Rust side asking whether to quit while work runs. */
export function useQuitRequest(): QuitRequest {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    // Outside the app there is nothing to listen to.
    watchQuit(() => setAsking(true)).catch(() => undefined);
  }, []);
  const quit = useCallback(() => void quitApp(), []);
  const keep = useCallback(() => setAsking(false), []);
  return { asking, quit, keep };
}
