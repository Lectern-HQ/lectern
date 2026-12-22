import { failureMessage, type FailureAction, type JobFailure } from "../job/failures";
import { phrase } from "../job/messages";
import { Button } from "./Button";
import { Notice } from "./Notice";
import { OpenAccessSettings } from "./OpenAccessSettings";

/** Props of {@link FailureNotice}. */
interface Props {
  /** Why the job stopped, as the Rust side reported it. */
  failure: JobFailure;
  /** Runs the same job again, when trying again may help; no Retry without it. */
  onRetry?: () => void;
  /** Takes a way out the failure offers besides Retry; no such buttons without it. */
  onAction?: (action: FailureAction) => void;
}

/** The button for each way out besides Retry. */
const ACTION_LABELS: Readonly<Record<FailureAction, string>> = {
  chooseBrowser: "Choose another browser",
  logInInside: phrase("logInInside"),
};

/** Why a job stopped and what to do about it, in the words of `app/shared/failures.json`, with
 *  Retry, the failure's other ways out and, when it needs Full Disk Access, Open System
 *  Settings. */
export function FailureNotice({ failure, onRetry, onAction }: Props) {
  const message = failureMessage(failure);
  const retry = message.retry ? onRetry : undefined;
  const others = onAction ? message.actions : [];
  const settings = failure.kind === "needsAccess";
  const actions = (retry || others.length > 0 || settings) && (
    <>
      {retry && (
        <Button tone="primary" onClick={retry}>
          Retry
        </Button>
      )}
      {others.map((action) => (
        <Button key={action} onClick={() => onAction?.(action)}>
          {ACTION_LABELS[action]}
        </Button>
      ))}
      {settings && <OpenAccessSettings />}
    </>
  );
  return (
    <Notice title={message.title} actions={actions} alert>
      {message.body}
    </Notice>
  );
}
