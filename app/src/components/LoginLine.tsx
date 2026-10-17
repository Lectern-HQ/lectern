import type { LoginStatus } from "../api/tauri";
import { failureMessage } from "../job/failures";
import { Icon } from "./Icons";

/** Props of {@link LoginLine}. */
interface Props {
  /** `undefined` while checking, `null` when the check failed or the link is unusable. */
  status: LoginStatus | null | undefined;
}

/** "Using your Dia login", or what to do when no browser is logged in. */
export function LoginLine({ status }: Props) {
  if (status === undefined) return <span>Checking which browser is logged in…</span>;
  if (status === null) return null;
  if (status.browser) return <UsingLogin browser={status.browser} />;
  // The same words as the failure a job stops with when no browser is logged in.
  const { body } = failureMessage({
    kind: "notLoggedIn",
    host: status.host,
    browser: null,
    unreadable: status.unreadable,
    needsAccess: status.needsAccess,
  });
  return (
    <>
      <Icon name="warning" small />
      <span>{body}</span>
    </>
  );
}

/** "Using your Dia login", with the lock: the browser whose login a job reads. */
export function UsingLogin({ browser }: { browser: string }) {
  return (
    <>
      <Icon name="lock" small />
      <span>Using your {browser} login</span>
    </>
  );
}
