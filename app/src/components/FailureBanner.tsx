import { failureMessage, type JobFailure } from "../job/failures";
import { Banner } from "./Banner";

/** Props of {@link FailureBanner}. */
interface Props {
  /** Why the job stopped, as the Rust side reported it. */
  failure: JobFailure;
}

/** Why a job stopped and what to do about it, in the words of `app/shared/failures.json`, as
 *  an error when the user cannot fix it inside the app, else as a warning. */
export function FailureBanner({ failure }: Props) {
  const message = failureMessage(failure);
  return (
    <Banner tone={message.error ? "err" : "warn"} icon={message.error ? "stop" : "warning"} title={message.title}>
      {message.body}
    </Banner>
  );
}
