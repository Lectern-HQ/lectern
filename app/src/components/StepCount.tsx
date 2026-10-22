/** The first run's screens, in order: the one list the step numbers come from. */
const FIRST_RUN = ["welcome", "browser", "access", "model"] as const;

/** One screen of the first run. */
export type FirstRunStep = (typeof FIRST_RUN)[number];

/** Where the user is in the first run, as plain text: "Step 2 of 4". */
export function StepCount({ step }: { step: FirstRunStep }) {
  return <div className="t-cap">{`Step ${FIRST_RUN.indexOf(step) + 1} of ${FIRST_RUN.length}`}</div>;
}
