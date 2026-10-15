/**
 * Progress in the user's words, one way per unit a step can count in (`unit` in
 * `app/shared/steps.json`). Adding a unit is one more entry here.
 */

import type { ProgressUnit } from "./model";

/** A size in kB, MB or GB. */
export function formatBytes(bytes: number): string {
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
