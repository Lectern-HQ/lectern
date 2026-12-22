/**
 * Progress in the user's words, one way per unit a step can count in (`unit` in
 * `app/shared/steps.json`). Adding a unit is one more entry here.
 */

import type { ProgressUnit } from "./model";

/** A size in kB, MB or GB. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1e10) return `${Math.round(bytes / 1e9)} GB`;
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.round(bytes / 1e3)} kB`;
}

/** The line under a running step for `done` out of `total`, in the step's unit. */
type RunningLine = (done: number, total: number | null) => string | undefined;
/** The line under a finished step: what it counted, `done` out of `total`, and the `took` seconds. */
type FinishedLine = (done: number, total: number | null, took: number) => string;

/** "Done in 6 s": a finished step that says only how long it took. */
const doneIn: FinishedLine = (_done, _total, took) => `Done in ${formatDuration(took)}`;

/** The detail lines under a step, while it runs and once done, for each unit. */
const DETAIL: Record<ProgressUnit, { running: RunningLine; finished: FinishedLine }> = {
  bytes: {
    running: (done, total) => (total ? `${formatBytes(done)} of ${formatBytes(total)}` : formatBytes(done)),
    finished: (done, total, took) => `${formatBytes(total ?? done)}, ${formatDuration(took)}`,
  },
  seconds: {
    running: (done, total) => (total ? `${Math.round(done / 60)} of ${Math.round(total / 60)} min` : undefined),
    finished: doneIn,
  },
  share: {
    running: (done, total) => `${Math.round((done / (total || 1)) * 100)}%`,
    finished: doneIn,
  },
};

/** The detail line for progress counted in `unit`, or nothing for a step without one: the
 *  running line, or the finished one once the step took `took` seconds. */
export function progressDetail(
  unit: ProgressUnit | undefined,
  done: number,
  total: number | null,
  took?: number,
): string | undefined {
  if (!unit) return undefined;
  return took === undefined ? DETAIL[unit].running(done, total) : DETAIL[unit].finished(done, total, took);
}

/** A length of time as the design writes it: `38 s` under a minute, then `52 min`, `1h 45min`
 *  or `2h 02min`. For a recording, and for how long a step took. */
export function formatDuration(seconds: number): string {
  const whole = Math.round(seconds);
  if (whole < 60) return `${whole} s`;
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${String(minutes % 60).padStart(2, "0")}min` : `${minutes} min`;
}

/** The months in full; a short day writes their first three letters. */
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The year, month's name and day of `2026-10-13`. */
function partsOf(day: string): { year: number; month: string; date: number } {
  const [year, month, date] = day.split("-").map(Number);
  return { year, month: MONTHS[month - 1] ?? "", date };
}

/** `2026-10-13` as `13 Oct 2026`, or as `13 October 2026` with `fullMonth`, as the design
 *  writes a plan's dates. */
export function formatDay(day: string, fullMonth = false): string {
  const { year, month, date } = partsOf(day);
  return `${date} ${fullMonth ? month : month.slice(0, 3)} ${year}`;
}

/** `2026-10-13` as `13 Oct`, where the year is plain from the rest of the list. */
export function formatDayOfYear(day: string): string {
  const { month, date } = partsOf(day);
  return `${date} ${month.slice(0, 3)}`;
}

/** `2026-10-13` as `October 2026`. */
export function formatMonth(day: string): string {
  const { year, month } = partsOf(day);
  return `${month} ${year}`;
}

/** What the line says while the transcription is still measuring its speed. */
export const MEASURING_TIME_LEFT = "Working out the time left";

/** The minutes a job has left, as the design writes them: `About 2 min left`. */
export function timeLeft(minutes: number): string {
  return `About ${minutes} min left`;
}

/** `share` (0 to 1) as a whole percentage, never under 0 or over 100. */
export function percentOf(share: number): number {
  return Math.round(Math.min(Math.max(share, 0), 1) * 100);
}
