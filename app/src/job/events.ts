/**
 * The events the Rust side sends while a job runs (`app/src-tauri/src/job.rs`), and how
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
  | { kind: "silences"; silences: Silence[] };

/** A silence at least this long is the break (the same rule as the saved .txt). */
const BREAK_MIN_SECONDS = 5 * 60;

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
      return reportProgress(job, "silence", 1, breakDetail(event.silences));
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

/** "Break skipped, 17 min", or "No break found". */
export function breakDetail(silences: Silence[]): string {
  const breaks = silences.filter((s) => s.end !== null && s.end - s.start >= BREAK_MIN_SECONDS);
  if (breaks.length === 0) return "No break found";
  const minutes = breaks.reduce((sum, s) => sum + ((s.end ?? s.start) - s.start), 0) / 60;
  return `Break skipped, ${Math.round(minutes)} min`;
}

/** A size in kB, MB or GB, as shown under the download step. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.round(bytes / 1e3)} kB`;
}
