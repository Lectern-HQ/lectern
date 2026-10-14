import type { LoginStatus } from "../api/tauri";
import { Icon } from "./Icons";

/** Props of {@link LoginLine}. */
interface Props {
  /** `undefined` while checking, `null` when the check failed. */
  status: LoginStatus | null | undefined;
  /** The lecture's site, named when no browser is logged in. */
  host: string;
}

/** "Using your Dia login", or what to do when no browser is logged in. */
export function LoginLine({ status, host }: Props) {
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
      <span>No browser is logged in to {host}. Log in there in your browser, then come back.</span>
    </>
  );
}
