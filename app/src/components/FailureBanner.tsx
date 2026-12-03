import { failureMessage, type FailureAction, type JobFailure } from "../job/failures";
import { APP_NAME } from "../job/messages";
import { Banner } from "./Banner";
import { OpenAccessSettings } from "./OpenAccessSettings";

/** Props of {@link FailureBanner}. */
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
  logInInside: `Log in inside ${APP_NAME}`,
  cookiesFile: "Log in with a cookies.txt instead",
};

/** Why a job stopped and what to do about it, in the words of `app/shared/failures.json`, as
 *  an error when the user cannot fix it inside the app, else as a warning, with Retry, the
 *  failure's other ways out and, when it needs Full Disk Access, Open System Settings. */
export function FailureBanner({ failure, onRetry, onAction }: Props) {
  const message = failureMessage(failure);
  const retry = message.retry ? onRetry : undefined;
  const actions = onAction ? message.actions : [];
  const settings = failure.kind === "needsAccess";
  return (
    <Banner tone={message.error ? "err" : "warn"} icon={message.error ? "stop" : "warning"} title={message.title}>
      {message.body}
      {(retry || actions.length > 0 || settings) && (
        <div className="banner-actions">
          {retry && (
            <button className="btn btn-sm btn-primary" type="button" onClick={retry}>
              Retry
            </button>
          )}
          {actions.map((action) => (
            <button key={action} className="btn btn-sm" type="button" onClick={() => onAction?.(action)}>
              {ACTION_LABELS[action]}
            </button>
          ))}
          {settings && <OpenAccessSettings small />}
        </div>
      )}
    </Banner>
  );
}
