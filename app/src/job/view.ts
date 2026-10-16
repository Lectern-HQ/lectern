/**
 * The job's state as Rust sends it (`JobView` in `app/src-tauri/src/job/view.rs`), and how
 * each step's measure reads on screen. Rust decides where each step is; this file only
 * words it.
 */

import { breakSkipped, PHRASES } from "./messages";
import { STEPS, type Job, type JobState, type Step, type StepId, type StepState } from "./model";
import { progressDetail, timeLeft } from "./units";

/** A long silence, in seconds from the start of the recording. */
export interface Silence {
  /** Where the silence starts, in seconds. */
  start: number;
  /** Where it ends, or `null` when it runs to the end of the recording. */
  end: number | null;
}

/** What a running step last measured (`Measure` in Rust). */
export type Measure =
  | { kind: "progress"; done: number; total: number | null; minutesLeft?: number }
  | { kind: "break"; minutes: number | null }
  | { kind: "waitingForLogin"; browser: string };

/** One step as Rust sends it. */
export interface StepView {
  /** Which step this is. */
  id: StepId;
  /** Where it is. */
  state: StepState;
  /** What it last measured, if anything. */
  measure?: Measure;
}

/** The whole job as Rust sends it, each time it changes. */
export interface JobView {
  /** Where the job is. */
  state: JobState;
  /** Every step, in order. */
  steps: StepView[];
}

/** The job's state and steps from what Rust sent, with each measure put into words. */
export function fromView(view: JobView): Pick<Job, "state" | "steps"> {
  return { state: view.state, steps: view.steps.map(stepOf) };
}

/** One step for the screen: its progress bar and the line under it. */
function stepOf({ id, state, measure }: StepView): Step {
  switch (measure?.kind) {
    case undefined:
      return { id, state };
    case "progress": {
      const share = measure.total ? Math.min(1, Math.max(0, measure.done / measure.total)) : 0;
      const unit = STEPS.find((s) => s.id === id)?.unit;
      const detail = progressDetail(unit, measure.done, measure.total);
      const left = measure.minutesLeft === undefined ? undefined : timeLeft(measure.minutesLeft);
      return { id, state, progress: share, detail: left && detail ? `${detail}, ${left}` : detail };
    }
    case "break":
      return { id, state, progress: 1, detail: breakDetail(measure.minutes) };
    case "waitingForLogin":
      return { id, state, detail: `Waiting for ${measure.browser} to save your new login` };
  }
}

/** "Break skipped, 17 min", or "No break found". Which silence is the break is decided on
 * the Rust side (`Silence::is_break`), so the window and the saved `.txt` agree. */
export function breakDetail(breakMinutes: number | null): string {
  return breakMinutes === null ? PHRASES.noBreak : breakSkipped(breakMinutes);
}
