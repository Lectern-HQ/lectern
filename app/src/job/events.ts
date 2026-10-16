/**
 * The events the Rust side sends while a job runs (`app/src-tauri/src/job/events.rs`), and how
 * each one changes the job model.
 */

import { completeStep, reportProgress, STEPS, type Job, type StepId } from "./model";
import { breakSkipped, PHRASES } from "./messages";
import { progressDetail } from "./units";

/** A long silence, in seconds from the start of the recording. */
export interface Silence {
  /** Where the silence starts, in seconds. */
  start: number;
  /** Where it ends, or `null` when it runs to the end of the recording. */
  end: number | null;
}

/** One event from the Rust side, matching `JobEvent` in `app/src-tauri/src/job/events.rs`. */
export type JobEvent =
  | { kind: "stepStarted"; step: StepId }
  | { kind: "progress"; step: StepId; done: number; total: number | null }
  | { kind: "stepDone"; step: StepId }
  | { kind: "silences"; silences: Silence[]; breakMinutes: number | null };

/** The job after one event from the Rust side. */
export function applyEvent(job: Job, event: JobEvent): Job {
  switch (event.kind) {
    case "stepStarted":
      // The model starts each step when the one before it is done.
      return job;
    case "progress": {
      const share = event.total ? event.done / event.total : 0;
      const unit = STEPS.find((s) => s.id === event.step)?.unit;
      return reportProgress(job, event.step, share, progressDetail(unit, event.done, event.total));
    }
    case "silences":
      return reportProgress(job, "silence", 1, breakDetail(event.breakMinutes));
    case "stepDone":
      return completeStep(job, event.step);
  }
}

/** "Break skipped, 17 min", or "No break found". Which silence is the break is decided on
 * the Rust side (`Silence::is_break`), so the window and the saved `.txt` agree. */
export function breakDetail(breakMinutes: number | null): string {
  return breakMinutes === null ? PHRASES.noBreak : breakSkipped(breakMinutes);
}
