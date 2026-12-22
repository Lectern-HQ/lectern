import { useCallback, useRef, useState } from "react";

import { cancelJob, installModels, modelStatus, type ModelProgress, type ModelStatus } from "../api/tauri";
import { toFailure, type JobFailure } from "../job/failures";
import { useLoaded } from "./useLoaded";

/** Where the speech model stands. */
export type ModelSetup =
  | {
      /** Asking Rust whether the models are installed. */
      phase: "checking";
    }
  | {
      /** The models are installed (or the page runs outside the app). */
      phase: "ready";
    }
  | {
      /** Someone new, before the download. */
      phase: "welcome";
    }
  | ModelDownload;

/** The download of the missing models, as the setup screen shows it. */
export type ModelDownload =
  | {
      /** The models are gone, or were never downloaded, and no download began. */
      phase: "missing";
      /** The download's size in bytes. */
      bytes: number;
    }
  | {
      /** A download runs, or stopped before its end. */
      phase: "downloading" | "paused";
      /** How far it is. */
      progress: ModelProgress;
    }
  | {
      /** A download stopped by itself. */
      phase: "failed";
      /** How far it got. */
      progress: ModelProgress;
      /** Why it stopped. */
      failure: JobFailure;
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
 * them. A finished download resolves to Rust's new status, and after one that stopped Rust is
 * asked what it left, so the screen never says more than what is on the disk.
 * Outside the app (a plain browser) the check fails and the main screen is shown.
 */
export function useModels() {
  const [round, setRound] = useState(FIRST_CHECK);
  const loaded = useLoaded(round, modelStatus);
  // While a check runs again, Rust's last answer stays on screen.
  const last = useRef<ModelStatus | null | undefined>(undefined);
  if (loaded !== undefined) last.current = loaded;
  const [afterDownload, setAfterDownload] = useState<ModelStatus>();
  const [run, setRun] = useState<Download>();

  /** Asks the Rust side again whether the models are installed. */
  const check = useCallback(() => {
    setAfterDownload(undefined);
    setRound((r) => r + 1);
  }, []);

  const download = useCallback(() => {
    setRun({ running: true });
    installModels((progress) => setRun({ running: true, progress }))
      .then((status) => {
        setAfterDownload(status);
        setRun(undefined);
      })
      .catch(async (error: unknown) => {
        const reason = toFailure(error);
        const failure = reason.kind === "cancelled" ? undefined : reason;
        // Without an answer, the last progress is the best known.
        const left = await modelStatus().catch(() => undefined);
        if (left) setAfterDownload(left);
        setRun((r) => ({ running: false, progress: left ? undefined : r?.progress, failure }));
      });
  }, []);

  /** Stops the download; what was downloaded is kept, so `download` resumes it. */
  const pause = useCallback(() => void cancelJob(), []);

  const status = afterDownload ?? last.current;
  return { setup: setupOf(status, run), status, check, download, pause };
}

/** What the window shows for Rust's `status` and the download asked for in this session, if any. */
function setupOf(status: ModelStatus | null | undefined, run: Download | undefined): ModelSetup {
  if (status === undefined) return { phase: "checking" };
  if (status === null || status.installed) return { phase: "ready" };
  const { downloadBytes, partBytes } = status;
  const progress = run?.progress ?? { done: partBytes, total: partBytes + downloadBytes, minutesLeft: null };
  if (run?.running) return { phase: "downloading", progress };
  if (run?.failure) return { phase: "failed", progress, failure: run.failure };
  if (run || partBytes > 0) return { phase: "paused", progress };
  return status.welcome ? { phase: "welcome" } : { phase: "missing", bytes: downloadBytes };
}
