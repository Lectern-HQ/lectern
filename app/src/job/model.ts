/**
 * One transcription job: its steps in order and the state of each.
 *
 * Pure data and functions, no input or output: every change returns a new job, so the
 * interface can redraw from a value and the rules are tested without running anything.
 */

import shared from "../../shared/steps.json";
import type { JobFailure } from "./failures";

/** A step's name, from `app/shared/steps.json` (the Rust side's `StepId` is tested against it). */
export type StepId = string;

/** Where a step is: not started, running, finished, stopped by an error, or cancelled. */
export type StepState = "waiting" | "running" | "done" | "failed" | "cancelled";

/** Where the whole job is. */
export type JobState = "running" | "done" | "failed" | "cancelled";

/** One step of a job, as the progress screen shows it. */
export interface Step {
  /** Which step this is. */
  readonly id: StepId;
  /** Where the step is. */
  readonly state: StepState;
  /** 0 to 1, for steps that report it (download, transcription). */
  readonly progress?: number;
  /** A short line under the step, for example "212 MB of 466 MB". */
  readonly detail?: string;
}

/** One transcription job: its steps in order and the state of each. */
export interface Job {
  /** Tells one job from the next, so late events from an old job are ignored. */
  readonly id: string;
  /** The lecture link or the dropped file, as the user gave it. */
  readonly source: string;
  /** The transcript's language code. */
  readonly language: string;
  /** Where the whole job is. */
  readonly state: JobState;
  /** Every step, in the order they run. */
  readonly steps: readonly Step[];
  /** Set when the job failed: why, as the Rust side reported it. */
  readonly failure?: JobFailure;
}

/** What a step's progress counts: bytes downloaded, seconds of audio, or a share from 0 to 1. */
export type ProgressUnit = "bytes" | "seconds" | "share";

/** One step as `app/shared/steps.json` describes it. */
export interface StepInfo {
  /** The step's name. */
  readonly id: StepId;
  /** The label the design uses. */
  readonly label: string;
  /** Its share of the whole job's time, for the overall progress bar. */
  readonly weight: number;
  /** What its progress events count; absent for steps that report none. */
  readonly unit?: ProgressUnit;
}

/** The steps in the order they run, from `app/shared/steps.json` (a test checks each unit). */
export const STEPS = shared as readonly StepInfo[];

/** A change that the current state does not allow, which is always a bug in the caller. */
export class JobError extends Error {}

/** A new job; its first step is already running. */
export function createJob(id: string, source: string, language: string): Job {
  return {
    id,
    source,
    language,
    state: "running",
    steps: STEPS.map((s, i) => ({ id: s.id, state: i === 0 ? "running" : "waiting" })),
  };
}

/** The step that is running, if the job is still running. */
export function currentStep(job: Job): Step | undefined {
  return job.steps.find((s) => s.state === "running");
}

/** Reports progress of the running step. `progress` is clamped to 0 to 1. */
export function reportProgress(job: Job, step: StepId, progress: number, detail?: string): Job {
  requireRunning(job, step);
  const clamped = Math.min(1, Math.max(0, progress));
  return withStep(job, step, (s) => ({ ...s, progress: clamped, detail }));
}

/** Marks the running step done and starts the next one; after the last, the job is done. */
export function completeStep(job: Job, step: StepId): Job {
  requireRunning(job, step);
  const index = job.steps.findIndex((s) => s.id === step);
  const steps = job.steps.map((s, i): Step => {
    if (i === index) return { id: s.id, state: "done", detail: s.detail };
    if (i === index + 1) return { id: s.id, state: "running" };
    return s;
  });
  const last = index === steps.length - 1;
  return { ...job, steps, state: last ? "done" : "running" };
}

/** Marks the running step failed and stops the job. Later steps stay waiting. */
export function failStep(job: Job, step: StepId, failure: JobFailure): Job {
  requireRunning(job, step);
  const failed = withStep(job, step, (s) => ({ ...s, state: "failed" }));
  return { ...failed, state: "failed", failure };
}

/** Stops a running job at the user's request. Finished jobs are returned unchanged. */
export function cancelJob(job: Job): Job {
  if (job.state !== "running") return job;
  const steps = job.steps.map((s): Step => (s.state === "running" ? { ...s, state: "cancelled" } : s));
  return { ...job, steps, state: "cancelled" };
}

/** Share of the whole job that is done, 0 to 1, weighted by how long each step takes. */
export function overallProgress(job: Job): number {
  const total = STEPS.reduce((sum, s) => sum + s.weight, 0);
  const done = job.steps.reduce((sum, step) => {
    const weight = STEPS.find((s) => s.id === step.id)?.weight ?? 0;
    if (step.state === "done") return sum + weight;
    if (step.state === "running") return sum + weight * (step.progress ?? 0);
    return sum;
  }, 0);
  return done / total;
}

/**
 * One job at a time: returns the job to run next, or throws if another job is still
 * running. A finished, failed or cancelled job makes room for the next one.
 */
export function startNext(current: Job | undefined, next: Job): Job {
  if (current?.state === "running") {
    throw new JobError(`job ${current.id} is still running`);
  }
  return next;
}

/** Throws {@link JobError} unless the job is running and `step` is its running step. */
function requireRunning(job: Job, step: StepId): void {
  if (job.state !== "running") {
    throw new JobError(`job ${job.id} is ${job.state}`);
  }
  const running = currentStep(job);
  if (running?.id !== step) {
    throw new JobError(`step ${step} is not running (running: ${running?.id ?? "none"})`);
  }
}

/** The job with one step replaced by `change` applied to it. */
function withStep(job: Job, step: StepId, change: (s: Step) => Step): Job {
  return { ...job, steps: job.steps.map((s) => (s.id === step ? change(s) : s)) };
}
