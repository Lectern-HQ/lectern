/** Job states as Rust sends them, for tests. */

import { STEPS } from "../src/job/model";
import type { JobView, Measure } from "../src/job/view";

/** A job where every step before `step` is done and `step` runs with `measure`. The lecture is
 *  `title` once its download is done, as Rust sends it. */
export function viewAt(step: string, measure?: Measure, title = "Macroeconomics II, week 12"): JobView {
  const at = STEPS.findIndex((s) => s.id === step);
  const downloaded = at > STEPS.findIndex((s) => s.id === "download");
  return {
    state: "running",
    ...(downloaded && { title }),
    steps: STEPS.map(({ id }, i) => {
      if (i !== at) return { id, state: i < at ? "done" : "waiting" };
      return { id, state: "running", ...(measure && { measure }) };
    }),
  };
}

/** A job that has not started a step yet. */
export function waitingView(): JobView {
  return { state: "running", steps: STEPS.map(({ id }) => ({ id, state: "waiting" })) };
}
