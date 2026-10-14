import type { LoginStatus } from "../api/tauri";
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
  if (status.browser) {
    return (
      <>
        <Icon name="lock" small />
        <span>Using your {status.browser} login</span>
      </>
    );
  }
  return (
    <>
      <Icon name="warning" small />
      <span>No browser is logged in to {status.host}. Log in there in your browser, then come back.</span>
    </>
  );
}
