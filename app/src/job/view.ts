/**
 * The job's state as Rust sends it (`JobView` in `app/src-tauri/src/job/view.rs`), and how
 * its running step reads on screen. Rust decides where each step is; this file only
 * words it.
 */

import { STEPS, type JobState, type StepId, type StepInfo, type StepState } from "./model";
import { downloaded, percentOf, timeLeft } from "./units";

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
  /** The lecture's title from the site, once the download has it. */
  title?: string;
  /** Every step, in order. */
  steps: StepView[];
}

/** What the window says about a running lecture. */
export interface RunningWords {
  /** How much of the whole lecture is done, from 0 to 1. */
  share: number;
  /** The share as a percentage and, while it transcribes, the time left: `42%, about 6 min left`. */
  progress: string;
  /** The step's name: `Transcribing`. It changes only with the step. */
  stage: string;
  /** What the step says besides its name: how much is downloaded, or that a login is waited for. */
  detail?: string;
}

/** The part of its weight that a running step without a measure counts for, so the title moves. */
const UNMEASURED = 1 / 3;

/** The words for `view`, from its running step, or the next one between two. Without one, the
 *  job is about to start. */
export function runningWords(view: JobView = { state: "running", steps: [] }): RunningWords {
  const share = doneShare(view);
  const step = view.steps.find((s) => s.state === "running") ?? view.steps.find((s) => s.state !== "done") ?? view.steps.at(-1);
  const info = infoOf(step?.id) ?? STEPS[0];
  return {
    share,
    progress: [`${percentOf(share)}%`, timeLeftOf(step, info)].filter(Boolean).join(", "),
    stage: info.label,
    detail: detailOf(step?.measure, info),
  };
}

/** The share of the whole lecture that is done, each step weighing as long as it usually takes. */
function doneShare({ steps }: JobView): number {
  const total = STEPS.reduce((sum, { weight }) => sum + weight, 0);
  const done = steps.reduce((sum, step) => sum + (infoOf(step.id)?.weight ?? 0) * shareOf(step), 0);
  return done / total;
}

/** The share of `step` that is done, from 0 to 1. */
function shareOf({ id, state, measure }: StepView): number {
  if (state !== "running") return state === "done" ? 1 : 0;
  if (measure?.kind === "progress") return measure.total ? Math.min(1, Math.max(0, measure.done / measure.total)) : 0;
  return infoOf(id)?.unit ? 0 : UNMEASURED;
}

/** The time left, while the step is one Rust times: the transcription. */
function timeLeftOf(step: StepView | undefined, { unit }: StepInfo): string | undefined {
  if (unit !== "share") return undefined;
  const minutes = step?.measure?.kind === "progress" ? step.measure.minutesLeft : undefined;
  return minutes === undefined ? "working out the time left" : timeLeft(minutes);
}

/** What the step says besides its name, for {@link RunningWords.detail}. */
function detailOf(measure: Measure | undefined, { unit }: StepInfo): string | undefined {
  if (measure?.kind === "waitingForLogin") {
    return `Waiting for ${measure.browser} to save your new login, up to about ${measure.seconds} s`;
  }
  return measure?.kind === "progress" && unit === "bytes" ? downloaded(measure.done, measure.total) : undefined;
}

/** The step `id` as the shared list describes it. */
function infoOf(id: StepId | undefined): StepInfo | undefined {
  return STEPS.find((step) => step.id === id);
}
