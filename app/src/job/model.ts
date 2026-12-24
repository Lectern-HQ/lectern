/** The steps of a transcription, with their labels and weights from `app/shared/steps.json`, and
 *  the states Rust gives them. */

import shared from "../../shared/steps.json";

/** A step's name, from `app/shared/steps.json` (the Rust side's `StepId` is tested against it). */
export type StepId = string;

/** Where a step is: not started, running, finished, stopped by an error, or cancelled. */
export type StepState = "waiting" | "running" | "done" | "failed" | "cancelled";

/** Where the whole job is. */
export type JobState = "running" | "done" | "failed" | "cancelled";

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
