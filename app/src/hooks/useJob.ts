import { useCallback, useRef, useState } from "react";

import { cancelJob, startJob, type Transcript } from "../api/tauri";
import { applyEvent } from "../job/events";
import type { LanguageCode } from "../job/languages";
import { sentence } from "../job/messages";
import { cancelJob as markCancelled, createJob, currentStep, failStep, type Job } from "../job/model";

/** The job being shown, and its transcript once it is done. */
export interface RunningJob {
  /** The job and the state of each step. */
  job: Job;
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
    setState({ job: createJob(id, link, language) });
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

  return { state, start, cancel, reset };
}

/** The job after the Rust side stopped it: cancelled by the user, or failed at its step. */
function stopped(job: Job, error: unknown, byUser: boolean): Job {
  if (byUser) return markCancelled(job);
  const step = currentStep(job);
  return step ? failStep(job, step.id, sentence(error)) : job;
}
