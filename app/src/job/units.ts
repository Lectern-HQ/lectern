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

/** The detail line under a step for `done` out of `total`, in the step's unit. */
const DETAIL: Record<ProgressUnit, (done: number, total: number | null) => string | undefined> = {
  bytes: (done, total) => (total ? `${formatBytes(done)} of ${formatBytes(total)}` : formatBytes(done)),
  seconds: (done, total) => (total ? `${Math.round(done / 60)} of ${Math.round(total / 60)} min` : undefined),
  share: (done, total) => `${Math.round((done / (total || 1)) * 100)}%`,
};

/** The detail line for progress counted in `unit`, or nothing for a step without one. */
export function progressDetail(unit: ProgressUnit | undefined, done: number, total: number | null): string | undefined {
  return unit ? DETAIL[unit](done, total) : undefined;
}

/** A recording's length as the design writes it: `1h 45min`, `2h 02min`, or `52 min` under an hour. */
export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${String(minutes % 60).padStart(2, "0")}min` : `${minutes} min`;
}

/** The months in full; dates other than a plan's write their first three letters. */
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

/** `2026-10-13` as `13 Oct 2026`, or as `13 October 2026` with `fullMonth`, as the design
 *  writes a plan's dates. */
export function formatDay(day: string, fullMonth = false): string {
  const [year, month, date] = day.split("-").map(Number);
  const name = MONTHS[month - 1] ?? "";
  return `${date} ${fullMonth ? name : name.slice(0, 3)} ${year}`;
}

/** The minutes a job has left, as the design writes them: `About 2 min left`. */
export function timeLeft(minutes: number): string {
  return `About ${minutes} min left`;
}
