import type { InsideBefore, LinkCheck } from "../api/tauri";
import { LoginLine } from "../components/LoginLine";

/** Props of {@link LoginArea}. */
interface Props {
  /** The lecture's link once usable, else empty. */
  link: string;
  /** Rust's check of the link: `undefined` while checking. */
  status: LinkCheck | null | undefined;
  /** The chosen browser's name. */
  browser?: string;
  /** Before a check, the login inside where it replaces the browser's (see `LoginLine`). */
  before?: InsideBefore | null;
  /** Change: goes to Settings to choose the browser. */
  onChange: () => void;
  /** Opens the login window on the site, where Rust offers it. */
  onLogIn?: () => void;
  /** Forgets the logins made inside the app. */
  onSignOut?: () => void;
}

/** The main screen's login line: the browser's login or the one made inside the app, with
 *  Change. Nothing when there is neither. */
export function LoginArea({ link, status, browser, before, onChange, onLogIn, onSignOut }: Props) {
  const checked = !link ? null : status?.kind === "usable" ? status : status && null;
  if (!browser && !link && !before) return null;
  return (
    <div className="quiet-line login-line" aria-live="polite">
      <LoginLine status={checked} browser={browser} before={before} onLogIn={onLogIn} onSignOut={onSignOut} />
      {browser && (
        <button className="lnk" type="button" onClick={onChange}>
          Change
        </button>
      )}
    </div>
  );
}
