import { useCallback, useRef, useState } from "react";

import { cancelJob, installModels, modelStatus, type ModelProgress, type ModelStatus } from "../api/tauri";
import { toFailure, type JobFailure } from "../job/failures";
import { useLoaded } from "./useLoaded";

/** Where the first run's model download stands. */
export type ModelSetup =
  | {
      /** Asking the Rust side whether the models are installed. */
      phase: "checking";
    }
  | {
      /** The models are installed (or the page runs outside the app). */
      phase: "ready";
    }
  | {
      /** `needed` before and between downloads, `downloading` while one runs. */
      phase: "needed" | "downloading";
      /** What is left to download and the free space. */
      status: ModelStatus;
      /** The download's progress, once one started. */
      progress?: ModelProgress;
      /** Why the last download stopped, unless the user paused it. */
      failure?: JobFailure;
    };

/** A download started from the setup screen. */
interface Download {
  /** Whether it is running now. */
  running: boolean;
  /** Its progress, once one started. */
  progress?: ModelProgress;
  /** Why it stopped, unless the user paused it. */
  failure?: JobFailure;
}

/**
 * Whether the speech models are installed, and the download that installs them. The
 * status is loaded with `useLoaded`, again after each download and on `check`. Outside
 * the app (a plain browser) the check fails and the main screen is shown as before.
 */
export function useModels() {
  const [round, setRound] = useState(0);
  const loaded = useLoaded(round, modelStatus);
  // While a check runs again, the last answer stays on screen.
  const last = useRef<ModelStatus | null | undefined>(undefined);
  if (loaded !== undefined) last.current = loaded;
  const [run, setRun] = useState<Download>({ running: false });

  /** Asks the Rust side again whether the models are installed. */
  const check = useCallback(() => setRound((r) => r + 1), []);

  const download = useCallback(() => {
    setRun((r) => ({ running: true, progress: r.progress }));
    installModels((progress) => setRun((r) => ({ ...r, progress })))
      .then(() => {
        setRun((r) => ({ ...r, running: false }));
        check();
      })
      .catch((error: unknown) => {
        const failure = toFailure(error);
        setRun((r) => ({ ...r, running: false, failure: failure.kind === "cancelled" ? undefined : failure }));
      });
  }, [check]);

  /** Stops the download; what was downloaded is kept, so `download` resumes it. */
  const pause = useCallback(() => void cancelJob(), []);

  return { setup: setupOf(last.current, run, loaded === undefined), check, download, pause };
}

/** Where the download stands, from the last `status`, the download, and whether a check
 *  is running again (a finished download shows as running until its check answers). */
function setupOf(status: ModelStatus | null | undefined, run: Download, rechecking: boolean): ModelSetup {
  if (status === undefined) return { phase: "checking" };
  if (status === null || status.installed) return { phase: "ready" };
  const finishing = rechecking && run.progress !== undefined && !run.failure;
  const phase = run.running || finishing ? "downloading" : "needed";
  return { phase, status, progress: run.progress, failure: run.failure };
}
