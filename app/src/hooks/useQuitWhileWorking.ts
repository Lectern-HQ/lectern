import { useEffect } from "react";

import type { RunningJob } from "./useJob";
import type { ModelSetup } from "./useModels";
import { useQuitRequest } from "./useQuitRequest";

/** The work a quit would stop, if any. */
export type Work = "transcription" | "download" | undefined;

/** The work running now: the model download, or a transcription not finished yet. */
function workOf(job: RunningJob | undefined, setup: ModelSetup): Work {
  if (setup.phase === "downloading") return "download";
  return job?.job.state === "running" && !job.transcript ? "transcription" : undefined;
}

/**
 * Listens for the Rust side asking whether to quit while work runs. If the work ended
 * since Rust asked, nothing is lost: the app quits at once. Returns the work and the
 * question's state.
 */
export function useQuitWhileWorking(job: RunningJob | undefined, setup: ModelSetup) {
  const work = workOf(job, setup);
  const request = useQuitRequest();
  const { asking, quit } = request;
  useEffect(() => {
    if (asking && !work) quit();
  }, [asking, work, quit]);
  return { ...request, work };
}
