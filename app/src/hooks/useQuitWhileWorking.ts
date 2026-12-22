import { useEffect } from "react";

import type { ModelSetup } from "./useModels";
import type { Lectures } from "./useQueue";
import { useQuitRequest } from "./useQuitRequest";

/** The work a quit would stop, if any. */
export type Work = "transcription" | "download" | undefined;

/** The work running now: the model download, or the list of lectures. */
function workOf({ queue, starting }: Lectures, setup: ModelSetup): Work {
  if (setup.phase === "downloading") return "download";
  return queue.running || starting ? "transcription" : undefined;
}

/**
 * Listens for the Rust side asking whether to quit while work runs. If the work ended
 * since Rust asked, nothing is lost: the app quits at once. Returns the work and the
 * question's state.
 */
export function useQuitWhileWorking(lectures: Lectures, setup: ModelSetup) {
  const work = workOf(lectures, setup);
  const request = useQuitRequest();
  const { asking, quit } = request;
  useEffect(() => {
    if (asking && !work) quit();
  }, [asking, work, quit]);
  return { ...request, work };
}
