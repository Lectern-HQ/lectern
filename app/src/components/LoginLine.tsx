import type { InsideBefore, LoginStatus } from "../api/tauri";
import { phrase } from "../job/messages";
import { Icon } from "./Icons";

/** Props of {@link LoginLine}. */
interface Props {
  /** `undefined` while checking, `null` when the check failed or the link is unusable. */
  status: LoginStatus | null | undefined;
  /** The chosen browser's name, shown while the check runs. */
  browser?: string;
  /** Before a check: the login inside where it replaces the browser's, which is then never
   *  named; `undefined` while Rust is asked, `null` where the browser's login is read. */
  before?: InsideBefore | null;
  /** Opens the login window on the site, where Rust offers it. */
  onLogIn?: () => void;
  /** Forgets the logins made inside the app. */
  onSignOut?: () => void;
}

/** "Using your Dia login", the login made inside the app where it replaces the browser's,
 *  or that no browser has a login for the site. */
export function LoginLine({ status, browser, before, onLogIn, onSignOut }: Props) {
  if (!status) return <Unchecked checking={status === undefined} browser={browser} before={before} onSignOut={onSignOut} />;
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

/** The line before (or without) a usable check: the login inside where Rust says it replaces
 *  the browser's, else the chosen browser's login. */
function Unchecked({ checking, browser, before, onSignOut }: Omit<Props, "status"> & { checking: boolean }) {
  // Until Rust says whether the login inside replaces the browser's, no browser is named.
  if (before === undefined) return checking ? <span>Checking which browser is logged in…</span> : null;
  if (before?.signedIn) return <SignedIn host={before.signedIn} onSignOut={onSignOut} />;
  if (before) {
    return (
      <>
        <Icon name="lock" small />
        <span>{phrase("insideBefore")}</span>
      </>
    );
  }
  if (browser) return <UsingLogin browser={browser} />;
  return checking ? <span>Checking which browser is logged in…</span> : null;
}

/** "Signed in to the site in Lectern", with Sign out. */
function SignedIn({ host, onSignOut }: { host: string; onSignOut?: () => void }) {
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

/** "Signed in to the site in Lectern" with Sign out, or the offer to log in inside it. */
function InsideLine({ status, onLogIn, onSignOut }: Props & { status: LoginStatus }) {
  const host = status.host;
  if (status.inside === "signedIn") return <SignedIn host={host} onSignOut={onSignOut} />;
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
