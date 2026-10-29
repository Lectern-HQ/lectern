import { failureMessage, type FailureAction, type JobFailure } from "../job/failures";
import { Banner } from "./Banner";
import { OpenAccessSettings } from "./OpenAccessSettings";

/** Props of {@link FailureBanner}. */
interface Props {
  /** Why the job stopped, as the Rust side reported it. */
  failure: JobFailure;
  /** Runs the same job again, when trying again may help; no Retry without it. */
  onRetry?: () => void;
  /** Takes the way out the failure offers besides Retry; no such button without it. */
  onAction?: (action: FailureAction) => void;
}

/** The button for each way out besides Retry. */
const ACTION_LABELS: Readonly<Record<FailureAction, string>> = {
  chooseBrowser: "Choose another browser",
  cookiesFile: "Log in with a cookies.txt instead",
};

/** Why a job stopped and what to do about it, in the words of `app/shared/failures.json`, as
 *  an error when the user cannot fix it inside the app, else as a warning, with Retry, the
 *  failure's other way out and, when it needs Full Disk Access, Open System Settings. */
export function FailureBanner({ failure, onRetry, onAction }: Props) {
  const message = failureMessage(failure);
  const retry = message.retry ? onRetry : undefined;
  const action = onAction ? message.action : undefined;
  const settings = failure.kind === "needsAccess";
  return (
    <Banner tone={message.error ? "err" : "warn"} icon={message.error ? "stop" : "warning"} title={message.title}>
      {message.body}
      {(retry || action || settings) && (
        <div className="banner-actions">
          {retry && (
            <button className="btn btn-sm btn-primary" type="button" onClick={retry}>
              Retry
            </button>
          )}
          {action && (
            <button className="btn btn-sm" type="button" onClick={() => onAction?.(action)}>
              {ACTION_LABELS[action]}
            </button>
          )}
          {settings && <OpenAccessSettings small />}
        </div>
      )}
    </Banner>
  );
}
