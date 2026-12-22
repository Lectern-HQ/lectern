import { Button } from "../components/Button";
import { StepCount } from "../components/StepCount";
import { APP_NAME } from "../job/messages";

/** What happens, in order, after the first run. */
const STEPS = ["Download your lecture from your university's site.", "Download the speech model, once.", "Transcribe on your computer."];

/** The first screen of the first run: what Lectern does, and that nothing leaves the computer. */
export function WelcomeScreen({ onStart }: { onStart: () => void }) {
  return (
    <div className="col">
      <svg className="welcome-mark" viewBox="0 0 48 48" role="img" aria-label={APP_NAME}>
        <path d="M4 12L44 28V42H4Z" />
      </svg>
      <h1 className="page-title welcome-title">{APP_NAME} turns a recorded lecture into a clean transcript with timestamps.</h1>
      <div>
        <div className="strong">Everything stays on your computer.</div>
        <div className="text2">No account, no cloud. Nothing is uploaded.</div>
        <ul className="t-small welcome-steps">
          {STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ul>
      </div>
      <div className="foot-line">
        <Button tone="primary" large autoFocus onClick={onStart}>
          Continue
        </Button>
        <StepCount step="welcome" />
      </div>
    </div>
  );
}
