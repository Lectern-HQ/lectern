import { Button } from "../components/Button";
import { APP_NAME } from "../job/messages";

/** The first screen of the first run: what Lectern does. Continue starts the speech model's
 *  download. */
export function WelcomeScreen({ onStart }: { onStart: () => void }) {
  return (
    <>
      <svg className="welcome-mark" viewBox="0 0 48 48" role="img" aria-label={APP_NAME}>
        <path d="M4 12L44 28V42H4Z" />
      </svg>
      <h1 className="page-title welcome-title">Turn a recorded lecture into text</h1>
      <p className="welcome-text">Read it, search it, copy it. No account, and your lectures stay on your computer.</p>
      <Button tone="primary" large className="welcome-go" onClick={onStart}>
        Continue
      </Button>
    </>
  );
}
