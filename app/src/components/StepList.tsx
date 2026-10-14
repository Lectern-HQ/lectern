import { STEPS, type Step } from "../job/model";
import { Icon } from "./Icons";

/** The word shown at the right of each step, for each state. */
const STATE_LABEL: Record<Step["state"], string> = {
  waiting: "Waiting",
  running: "Running",
  done: "Done",
  failed: "Failed",
  cancelled: "Stopped",
};

/** A job's steps on a rail, with the running step's progress bar. */
export function StepList({ steps }: { steps: readonly Step[] }) {
  return (
    <ol className="steps" aria-label="Steps">
      {steps.map((step) => (
        <StepRow key={step.id} step={step} />
      ))}
    </ol>
  );
}

/** One step: its icon, name, detail line, progress bar and state. */
function StepRow({ step }: { step: Step }) {
  const label = STEPS.find((s) => s.id === step.id)?.label ?? step.id;
  const percent = Math.round((step.progress ?? 0) * 100);
  const className = step.state === "running" ? "step step-run" : step.state === "failed" ? "step step-fail" : "step";
  return (
    <li className={className}>
      <span className="step-icon">
        <StepIcon state={step.state} />
      </span>
      <div>
        <div className="step-text">
          <span className="step-name">{label}</span>
          {step.detail && <span className="step-note">{step.detail}</span>}
        </div>
        {step.state === "running" && step.progress !== undefined && (
          <div
            className="bar step-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label={label}
          >
            <i style={{ width: `${percent}%` }} />
          </div>
        )}
      </div>
      <div className="step-state">{STATE_LABEL[step.state]}</div>
    </li>
  );
}

/** The round icon on the rail: dashed circle, spinner, check mark or warning. */
function StepIcon({ state }: { state: Step["state"] }) {
  switch (state) {
    case "running":
      return <span className="spin" />;
    case "done":
      return (
        <span className="si si-done">
          <Icon name="check" />
        </span>
      );
    case "failed":
      return (
        <span className="si si-fail">
          <Icon name="warning" />
        </span>
      );
    default:
      return <span className="si si-wait" />;
  }
}
