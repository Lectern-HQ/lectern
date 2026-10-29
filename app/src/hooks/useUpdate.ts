import { useState } from "react";

import { cancelJob, checkUpdate, installUpdate, type ModelProgress, type UpdateStatus } from "../api/tauri";
import { toFailure, failureMessage } from "../job/failures";
import { useLoaded } from "./useLoaded";

/** The app's updates, as Rust says, and installing one. */
export interface Updates {
  /** What Rust said at start; `undefined` while checking, `null` when the check failed. */
  status: UpdateStatus | null | undefined;
  /** The download's progress once installing. */
  progress?: ModelProgress;
  /** Why the install failed, as a sentence, if it did. */
  problem?: string;
  /** Has Rust install the newer version; the app restarts when it is done. */
  install: () => void;
  /** Stops the download; the version is offered again, with no failure. */
  cancel: () => void;
  /** Asks Rust again whether a newer version is published. */
  check: () => void;
}

/** The first check, when the app opens; `check` counts up from it. */
const FIRST_CHECK = 0;

/** Checks for a newer version when the app opens and when asked, and installs it when asked. */
export function useUpdate(): Updates {
  const [round, setRound] = useState(FIRST_CHECK);
  const status = useLoaded(round, checkUpdate);
  const [progress, setProgress] = useState<ModelProgress>();
  const [problem, setProblem] = useState<string>();
  const install = () => {
    setProblem(undefined);
    setProgress({ done: 0, total: 0, minutesLeft: null });
    installUpdate(setProgress).catch((reason: unknown) => {
      setProgress(undefined);
      const failure = toFailure(reason);
      if (failure.kind !== "cancelled") setProblem(failureMessage(failure).body);
    });
  };
  const cancel = () => void cancelJob();
  const check = () => setRound((r) => r + 1);
  return { status, progress, problem, install, cancel, check };
}
