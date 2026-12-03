import type { LoginStatus } from "../api/tauri";
import { phrase } from "../job/messages";
import { Icon } from "./Icons";

/** Props of {@link LoginLine}. */
interface Props {
  /** `undefined` while checking, `null` when the check failed or the link is unusable. */
  status: LoginStatus | null | undefined;
  /** The chosen browser's name, shown while the check runs. */
  browser?: string;
  /** Opens the login window on the site, where Rust offers it. */
  onLogIn?: () => void;
  /** Forgets the logins made inside the app. */
  onSignOut?: () => void;
}

/** "Using your Dia login", the login made inside the app where it replaces the browser's,
 *  or that no browser has a login for the site. */
export function LoginLine({ status, browser, onLogIn, onSignOut }: Props) {
  if (status === undefined) {
    return browser ? <UsingLogin browser={browser} /> : <span>Checking which browser is logged in…</span>;
  }
  if (status === null) return browser ? <UsingLogin browser={browser} /> : null;
  if (status.inside) return <InsideLine status={status} onLogIn={onLogIn} onSignOut={onSignOut} />;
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

/** "Signed in to the site in Lectern" with Sign out, or the offer to log in inside it. */
function InsideLine({ status, onLogIn, onSignOut }: Props & { status: LoginStatus }) {
  const host = status.host;
  if (status.inside === "signedIn") {
    return (
      <>
        <Icon name="lock" small />
        <span>{phrase("signedInInside", { host })}</span>
        <button className="lnk" type="button" onClick={onSignOut}>
          {phrase("signOut")}
        </button>
      </>
    );
  }
  return (
    <>
      <span className="tone-warn">
        <Icon name="warning" small />
      </span>
      <span>{phrase("logInInsideLine", { host })}</span>
      <button className="lnk" type="button" onClick={onLogIn}>
        {phrase("logInInside")}
      </button>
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
