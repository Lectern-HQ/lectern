import { useCallback, useRef, useState } from "react";

import { cancelJob, startJob, type Transcript } from "../api/tauri";
import { toFailure } from "../job/failures";
import type { LanguageCode } from "../job/languages";
import { waitingJob, withFailure, type Job } from "../job/model";
import { fromView } from "../job/view";

/** The job being shown, and its transcript once it is done. */
export interface RunningJob {
  /** The job and the state of each step, as Rust last sent them. */
  job: Job;
  /** The language the user picked, to run the same job again. */
  language: LanguageCode;
  /** Set when the job is done. */
  transcript?: Transcript;
}

/**
 * Runs one job at a time on the Rust side and shows what it sends. The job's states and its
 * result come by two paths in any order: a state sets the steps, the result sets the
 * transcript or the failure, and neither undoes the other.
 */
export function useJob() {
  const [state, setState] = useState<RunningJob | undefined>(undefined);
  const nextId = useRef(1);

  const start = useCallback((link: string, language: LanguageCode) => {
    const id = `job-${nextId.current++}`;
    setState({ job: waitingJob(id, link, language), language });
    const update = (change: (s: RunningJob) => RunningJob) => setState((s) => (s && s.job.id === id ? change(s) : s));

    startJob(link, language, (view) => update((s) => ({ ...s, job: { ...s.job, ...fromView(view) } })))
      .then((transcript) => update((s) => ({ ...s, transcript })))
      .catch((error: unknown) => update((s) => ({ ...s, job: withFailure(s.job, toFailure(error)) })));
  }, []);

  const cancel = useCallback(() => void cancelJob(), []);

  const reset = useCallback(() => setState(undefined), []);

  const retry = useCallback(() => {
    if (state) start(state.job.source, state.language);
  }, [state, start]);

  return { state, start, cancel, reset, retry };
}
