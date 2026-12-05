/**
 * The job's state as Rust sends it (`JobView` in `app/src-tauri/src/job/view.rs`), and how
 * each step's measure reads on screen. Rust decides where each step is; this file only
 * words it.
 */

import { APP_NAME, breakSkipped, PHRASES } from "./messages";
import { STEPS, type Job, type JobState, type Step, type StepId, type StepState } from "./model";
import { progressDetail } from "./units";

/** A long silence, in seconds from the start of the recording. */
export interface Silence {
  /** Where the silence starts, in seconds. */
  start: number;
  /** Where it ends, or `null` when it runs to the end of the recording. */
  end: number | null;
}

/** The login step's source: a browser, or the login made inside the app (`browser` null,
 *  `inside` sent only then), and the lecture's site. */
export interface LoginMeasure {
  /** Its kind. */
  kind: "login";
  /** The browser's name, or null for the login made inside the app. */
  browser: string | null;
  /** The lecture's site. */
  host: string;
  /** Whether the login was made inside the app. */
  inside?: boolean;
}

/** What a running step last measured (`Measure` in Rust). */
export type Measure =
  | { kind: "progress"; done: number; total: number | null; minutesLeft?: number }
  | { kind: "break"; minutes: number | null }
  | LoginMeasure
  | { kind: "findingSpeech" }
  | { kind: "waitingForLogin"; browser: string; seconds: number };

/** One step as Rust sends it. */
export interface StepView {
  /** Which step this is. */
  id: StepId;
  /** Where it is. */
  state: StepState;
  /** What it last measured, if anything. */
  measure?: Measure;
  /** How long it took, in seconds, once done. */
  tookSeconds?: number;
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
function stepOf({ id, state, measure, tookSeconds }: StepView): Step {
  switch (measure?.kind) {
    case undefined:
      return { id, state };
    case "progress": {
      const share = measure.total ? Math.min(1, Math.max(0, measure.done / measure.total)) : 0;
      const unit = STEPS.find((s) => s.id === id)?.unit;
      const took = state === "done" ? tookSeconds : undefined;
      const detail = progressDetail(unit, measure.done, measure.total, took);
      return { id, state, progress: share, detail, minutesLeft: measure.minutesLeft };
    }
    case "login":
      return { id, state, detail: loginDetail(measure) };
    case "break":
      return { id, state, progress: 1, detail: breakDetail(measure.minutes) };
    case "findingSpeech":
      // No bar: whisper.cpp tells nothing while it looks for the speech. Only while it runs or
      // was stopped there: a step that finished (no speech) or failed says nothing more.
      return state === "running" || state === "cancelled" ? { id, state, detail: "Finding speech" } : { id, state };
    case "waitingForLogin":
      return {
        id,
        state,
        detail: `Waiting for ${measure.browser} to save your new login (up to about ${measure.seconds} s)`,
      };
  }
}

/** The login a job reads and then used: "Dia, mediaserver.unige.ch", or for the login made
 * inside the app "Lectern login, mediaserver.unige.ch". */
function loginDetail({ browser, host }: LoginMeasure): string {
  return browser === null ? `${APP_NAME} login, ${host}` : `${browser}, ${host}`;
}

/** "Break skipped, 17 min", or "No break found". Which silence is the break is decided on
 * the Rust side (`Silence::is_break`), so the window and the saved `.txt` agree. */
export function breakDetail(breakMinutes: number | null): string {
  return breakMinutes === null ? PHRASES.noBreak : breakSkipped(breakMinutes);
}
