/**
 * One transcription job as the screen draws it. Rust decides where each step is and sends
 * it (`view.ts`); this file holds the shapes, the steps' labels and weights from
 * `app/shared/steps.json`, and the overall progress bar.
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
  /** About how many minutes the step has left, when Rust can tell. */
  readonly minutesLeft?: number;
}

/** One transcription job, as last sent by Rust, with what the user asked for. */
export interface Job {
  /** Tells one job from the next, so late states from an old job are ignored. */
  readonly id: string;
  /** The lecture link, as the user gave it. */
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
  /** What its progress counts; absent for steps that report none. */
  readonly unit?: ProgressUnit;
}

/** The steps in the order they run, from `app/shared/steps.json` (a test checks each unit). */
export const STEPS = shared as readonly StepInfo[];

/** A job Rust has not sent a state for yet: every step waiting. */
export function waitingJob(id: string, source: string, language: string): Job {
  return { id, source, language, state: "running", steps: STEPS.map((s) => ({ id: s.id, state: "waiting" })) };
}

/** The job once its command failed with `failure`. Its state stays what Rust sent. */
export function withFailure(job: Job, failure: JobFailure): Job {
  return { ...job, failure };
}

/** The running step: its minutes left once Rust can tell, and whether Rust times it at all
 *  (the transcription, the one step whose progress is a share). */
export function timeLeftOf(job: Job): { minutes?: number; timed: boolean } {
  const step = job.steps.find((s) => s.state === "running");
  const timed = STEPS.find((s) => s.id === step?.id)?.unit === "share";
  return { minutes: step?.minutesLeft, timed };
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
