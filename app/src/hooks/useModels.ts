import { useCallback, useRef, useState } from "react";

import { cancelJob, installModels, modelStatus, type ModelProgress, type ModelStatus } from "../api/tauri";
import { toFailure, type JobFailure } from "../job/failures";
import { useLoaded } from "./useLoaded";

/** Where the first run's model download stands, as the setup screen shows it. */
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
      /** `needed` before and between downloads, `downloading` while one runs, `done` once
       *  this download installed the models, until the user continues. */
      phase: "needed" | "downloading" | "done";
      /** What is left to download and the free space. */
      status: ModelStatus;
      /** The download's progress, once one started. */
      progress?: ModelProgress;
      /** Why the last download stopped, unless the user paused it. */
      failure?: JobFailure;
    };

/** The download the window asked for: whether Rust is still on it, and what it sent. */
interface Download {
  /** Whether the download command is still running. */
  running: boolean;
  /** Its progress, once Rust sent some. */
  progress?: ModelProgress;
  /** Why it stopped, unless the user paused it. */
  failure?: JobFailure;
}

/** The one thing `useModels` loads first; `check` loads it again. */
const FIRST_CHECK = 0;

/**
 * Whether the speech models are installed, as Rust says, and the download that installs
 * them. A finished download resolves to Rust's new status, which is shown as it is.
 * Outside the app (a plain browser) the check fails and the main screen is shown.
 */
export function useModels() {
  const [round, setRound] = useState(FIRST_CHECK);
  const loaded = useLoaded(round, modelStatus);
  // While a check runs again, Rust's last answer stays on screen.
  const last = useRef<ModelStatus | null | undefined>(undefined);
  if (loaded !== undefined) last.current = loaded;
  const [installed, setInstalled] = useState<ModelStatus>();
  const [run, setRun] = useState<Download>({ running: false });
  const [continued, setContinued] = useState(false);

  /** Asks the Rust side again whether the models are installed. */
  const check = useCallback(() => {
    setInstalled(undefined);
    setRound((r) => r + 1);
  }, []);

  const download = useCallback(() => {
    setRun((r) => ({ running: true, progress: r.progress }));
    installModels((progress) => setRun((r) => ({ ...r, progress })))
      .then((status) => {
        setInstalled(status);
        setRun((r) => ({ ...r, running: false }));
      })
      .catch((error: unknown) => {
        const failure = toFailure(error);
        setRun((r) => ({ ...r, running: false, failure: failure.kind === "cancelled" ? undefined : failure }));
      });
  }, []);

  /** Stops the download; what was downloaded is kept, so `download` resumes it. */
  const pause = useCallback(() => void cancelJob(), []);

  /** Leaves the finished download for the main screen. */
  const finish = useCallback(() => setContinued(true), []);

  const status = installed ?? last.current;
  return { setup: setupOf(status, run, continued), status, check, download, pause, finish };
}

/** What the setup screen shows for Rust's `status` and the download the window asked for:
 *  a download that installed the models stays on screen until the user `continued`. */
function setupOf(status: ModelStatus | null | undefined, run: Download, continued: boolean): ModelSetup {
  if (status === undefined) return { phase: "checking" };
  if (status?.installed && run.progress && !continued) return { phase: "done", status, progress: run.progress };
  if (status === null || status.installed) return { phase: "ready" };
  return { phase: run.running ? "downloading" : "needed", status, progress: run.progress, failure: run.failure };
}
