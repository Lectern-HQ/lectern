import { useCallback, useEffect, useRef, useState } from "react";

import { cancelJob, installModels, modelStatus, type ModelProgress, type ModelStatus } from "../api/tauri";
import { toFailure, type JobFailure } from "../job/failures";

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

/**
 * Whether the speech models are installed, and the download that installs them. Outside
 * the app (a plain browser) the check fails and the main screen is shown as before.
 */
export function useModels() {
  const [setup, setSetup] = useState<ModelSetup>({ phase: "checking" });
  const mounted = useRef(true);
  const update = useCallback((next: ModelSetup | ((s: ModelSetup) => ModelSetup)) => {
    if (mounted.current) setSetup(next);
  }, []);

  /** Asks the Rust side again whether the models are installed. */
  const check = useCallback(
    () =>
      modelStatus()
        .then((status) => update(status.installed ? { phase: "ready" } : { phase: "needed", status }))
        .catch(() => update({ phase: "ready" })),
    [update],
  );

  useEffect(() => {
    mounted.current = true;
    void check();
    return () => {
      mounted.current = false;
    };
  }, [check]);

  const download = useCallback(() => {
    update((s) => (s.phase === "needed" ? { ...s, phase: "downloading", failure: undefined } : s));
    installModels((progress) => update((s) => (s.phase === "downloading" ? { ...s, progress } : s)))
      .then(check)
      .catch((error: unknown) => {
        const failure = toFailure(error);
        update((s) =>
          s.phase === "downloading"
            ? { ...s, phase: "needed", failure: failure.kind === "cancelled" ? undefined : failure }
            : s,
        );
      });
  }, [check, update]);

  /** Stops the download; what was downloaded is kept, so `download` resumes it. */
  const pause = useCallback(() => void cancelJob(), []);

  return { setup, check, download, pause };
}
