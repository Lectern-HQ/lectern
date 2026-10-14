/**
 * The events the Rust side sends while a job runs (`app/src-tauri/src/job/events.rs`), and how
 * each one changes the job model.
 */

import { completeStep, reportProgress, type Job, type StepId } from "./model";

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
      return reportProgress(job, event.step, share, progressDetail(event));
    }
    case "silences":
      return reportProgress(job, "silence", 1, breakDetail(event.breakMinutes));
    case "stepDone":
      return completeStep(job, event.step);
  }
}

/** The detail line under a step for a progress event, in the design's words. */
function progressDetail(event: { step: StepId; done: number; total: number | null }): string | undefined {
  if (event.step === "download") {
    return event.total ? `${formatBytes(event.done)} of ${formatBytes(event.total)}` : formatBytes(event.done);
  }
  if (event.step === "audio" && event.total) {
    return `${Math.round(event.done / 60)} of ${Math.round(event.total / 60)} min`;
  }
  if (event.step === "transcribe") {
    return `${Math.round(event.done * 100)}%`;
  }
  return undefined;
}

/** "Break skipped, 17 min", or "No break found". Which silence is the break is decided on
 * the Rust side (`Silence::is_break`), so the window and the saved `.txt` agree. */
export function breakDetail(breakMinutes: number | null): string {
  return breakMinutes === null ? "No break found" : `Break skipped, ${breakMinutes} min`;
}

/** A size in kB, MB or GB, as shown under the download step. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.round(bytes / 1e3)} kB`;
}
