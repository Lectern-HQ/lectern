import { failureMessage, type JobFailure } from "../job/failures";
import { Banner } from "./Banner";

/** Props of {@link FailureBanner}. */
interface Props {
  /** Why the job stopped, as the Rust side reported it. */
  failure: JobFailure;
}

/** Why a job stopped and what to do about it, in the words of `app/shared/failures.json`. A
 *  failure that cannot be retried is one the user cannot fix inside the app, so it is an error. */
export function FailureBanner({ failure }: Props) {
  const message = failureMessage(failure);
  return (
    <Banner tone={message.retry ? "warn" : "err"} icon={message.retry ? "warning" : "stop"} title={message.title}>
      {message.body}
    </Banner>
  );
}
