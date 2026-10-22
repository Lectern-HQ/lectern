/** Job states as Rust sends them, for tests. */

import { STEPS, type StepState } from "../src/job/model";
import type { JobView, Measure } from "../src/job/view";

/**
 * A job where every step before `step` is done and `step` is `state` (running by default)
 * with `measure`; the job's state follows the step's.
 */
export function viewAt(step: string, state: StepState = "running", measure?: Measure): JobView {
  const at = STEPS.findIndex((s) => s.id === step);
  return {
    state: state === "running" || state === "waiting" ? "running" : state === "done" ? "done" : state,
    steps: STEPS.map((s, i) => {
      if (i < at) return { id: s.id, state: "done" };
      if (i > at) return { id: s.id, state: "waiting" };
      return measure ? { id: s.id, state, measure } : { id: s.id, state };
    }),
  };
}

/** A job whose every step is done. */
export function doneView(): JobView {
  return { state: "done", steps: STEPS.map((s) => ({ id: s.id, state: "done" })) };
}
