import { useState } from "react";

import {
  cancelJob,
  checkUpdate,
  installUpdate,
  type ModelProgress,
  type UpdateProblem,
  type UpdateStatus,
} from "../api/tauri";
import { toFailure } from "../job/failures";
import { useLoaded } from "./useLoaded";

/** The app's updates, as Rust says, and installing one. */
export interface Updates {
  /** What Rust said at the last check; `undefined` while checking, `null` when it failed. */
  status: UpdateStatus | null | undefined;
  /** When Rust last answered a check, unless that check is under way or failed. */
  checkedAt?: Date;
  /** The download's progress once installing. */
  progress?: ModelProgress;
  /** Why the install failed, if it did. */
  problem?: UpdateProblem;
  /** Has Rust install the newer version; the app restarts when it is done. */
  install: () => void;
  /** Stops the download; the version is offered again, with no failure. */
  cancel: () => void;
  /** Asks Rust again whether a newer version is published. */
  check: () => void;
}

/** The first check, when the app opens; `check` counts up from it. */
const FIRST_CHECK = 0;

/** How long `Checking for updates...` shows at least after Check for updates, so a check that
 *  Rust answers at once is still seen. */
const CHECKING_SHOWN_MS = 600;

/** What one check found, and when Rust answered. */
interface Checked {
  /** Rust's answer. */
  status: UpdateStatus;
  /** When it came. */
  at: Date;
}

/** Asks Rust for check `round`, noting when it answered. One asked for by hand takes at least
 *  {@link CHECKING_SHOWN_MS}; the first, when the app opens, does not wait. */
async function checkRound(round: number): Promise<Checked> {
  const shown = new Promise((done) => setTimeout(done, round === FIRST_CHECK ? 0 : CHECKING_SHOWN_MS));
  const [status] = await Promise.all([checkUpdate(), shown]);
  return { status, at: new Date() };
}

/** Checks for a newer version when the app opens and when asked, and installs it when asked. */
export function useUpdate(): Updates {
  const [round, setRound] = useState(FIRST_CHECK);
  const checked = useLoaded(round, checkRound);
  const status = checked && checked.status;
  const [progress, setProgress] = useState<ModelProgress>();
  const [problem, setProblem] = useState<UpdateProblem>();
  const install = () => {
    setProblem(undefined);
    setProgress({ done: 0, total: 0, minutesLeft: null });
    installUpdate(setProgress).catch((reason: unknown) => {
      setProgress(undefined);
      const failure = toFailure(reason);
      if (failure.kind === "cancelled") return;
      // Rust logs the detail; anything that is not an update's own failure is `other`.
      setProblem(failure.kind === "updateFailed" ? failure.problem : "other");
    });
  };
  const cancel = () => void cancelJob();
  const check = () => setRound((r) => r + 1);
  return { status, checkedAt: checked?.at, progress, problem, install, cancel, check };
}
