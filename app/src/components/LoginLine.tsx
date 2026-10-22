import type { LoginStatus } from "../api/tauri";
import { Icon } from "./Icons";

/** Props of {@link LoginLine}. */
interface Props {
  /** `undefined` while checking, `null` when the check failed or the link is unusable. */
  status: LoginStatus | null | undefined;
  /** The chosen browser's name, shown while the check runs. */
  browser?: string;
}

/** "Using your Dia login", or that no browser has a login for the site. */
export function LoginLine({ status, browser }: Props) {
  if (status === undefined) {
    return browser ? <UsingLogin browser={browser} /> : <span>Checking which browser is logged in…</span>;
  }
  if (status === null) return browser ? <UsingLogin browser={browser} /> : null;
  if (status.browser) return <UsingLogin browser={status.browser} />;
  return (
    <>
      <span className="tone-warn">
        <Icon name="warning" small />
      </span>
      <span>No login for {status.host}</span>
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
