import { useCallback, useRef, useState } from "react";

import { cancelJob, startJob, type Transcript } from "../api/tauri";
import { applyEvent } from "../job/events";
import { toFailure } from "../job/failures";
import type { LanguageCode } from "../job/languages";
import { cancelJob as markCancelled, createJob, currentStep, failStep, type Job } from "../job/model";

/** The job being shown, and its transcript once it is done. */
export interface RunningJob {
  /** The job and the state of each step. */
  job: Job;
  /** The language the user picked, to run the same job again. */
  language: LanguageCode;
  /** Set when the job is done. */
  transcript?: Transcript;
}

/** Runs one job at a time on the Rust side and keeps its model up to date. */
export function useJob() {
  const [state, setState] = useState<RunningJob | undefined>(undefined);
  const cancelRequested = useRef(false);
  const nextId = useRef(1);

  const start = useCallback((link: string, language: LanguageCode) => {
    cancelRequested.current = false;
    const id = `job-${nextId.current++}`;
    setState({ job: createJob(id, link, language), language });
    const update = (change: (s: RunningJob) => RunningJob) =>
      setState((s) => (s && s.job.id === id ? change(s) : s));

    startJob(link, language, (event) => update((s) => ({ ...s, job: applyEvent(s.job, event) })))
      .then((transcript) => update((s) => ({ ...s, transcript })))
      .catch((error: unknown) => update((s) => ({ ...s, job: stopped(s.job, error, cancelRequested.current) })));
  }, []);

  const cancel = useCallback(() => {
    cancelRequested.current = true;
    void cancelJob();
  }, []);

  const reset = useCallback(() => setState(undefined), []);

  const retry = useCallback(() => {
    if (state) start(state.job.source, state.language);
  }, [state, start]);

  return { state, start, cancel, reset, retry };
}

/** The job after the Rust side stopped it: cancelled by the user, or failed at its step. */
function stopped(job: Job, error: unknown, byUser: boolean): Job {
  const failure = toFailure(error);
  if (byUser || failure.kind === "cancelled") return markCancelled(job);
  const step = currentStep(job);
  return step ? failStep(job, step.id, failure) : job;
}
