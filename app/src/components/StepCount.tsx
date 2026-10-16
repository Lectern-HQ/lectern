/** How many screens the first run has: welcome, browser, permission, speech model. */
const FIRST_RUN_STEPS = 4;

/** Where the user is in the first run, as plain text: "Step 2 of 4". */
export function StepCount({ step }: { step: number }) {
  return <div className="t-cap">{`Step ${step} of ${FIRST_RUN_STEPS}`}</div>;
}
