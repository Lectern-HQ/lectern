import { droppedCookies, type InsideBefore, type LinkCheck } from "../api/tauri";
import { DroppedLine } from "../components/DroppedLine";
import { LoginLine } from "../components/LoginLine";
import { useLoaded } from "../hooks/useLoaded";

/** Loads what the dropped file has for the link in `key` (`<file name>\n<link>`). */
function loadDropped(key: string) {
  return droppedCookies(key.slice(key.indexOf("\n") + 1));
}

/** Props of {@link LoginArea}. */
interface Props {
  /** The lecture's link once usable, else empty. */
  link: string;
  /** Rust's check of the link: `undefined` while checking. */
  status: LinkCheck | null | undefined;
  /** The name of the dropped cookies.txt in use, if any. */
  taken?: string;
  /** The chosen browser's name. */
  browser?: string;
  /** Before a check, the login inside where it replaces the browser's (see `LoginLine`). */
  before?: InsideBefore | null;
  /** Change: goes to Settings for a browser login, or back to the cookies.txt guide for a file. */
  onChange: () => void;
  /** Opens the login window on the site, where Rust offers it. */
  onLogIn?: () => void;
  /** Forgets the logins made inside the app. */
  onSignOut?: () => void;
}

/** The main screen's login line: the dropped cookies.txt as Rust read it for the link, or the
 *  browser's login, with Change. Nothing when there is neither. */
export function LoginArea({ link, status, taken, browser, before, onChange, onLogIn, onSignOut }: Props) {
  const dropped = useLoaded(taken && link ? `${taken}\n${link}` : undefined, loadDropped);
  const checked = !link ? null : status?.kind === "usable" ? status : status && null;
  if (!taken && !browser && !link && !before) return null;
  return (
    <div className="quiet-line login-line" aria-live="polite">
      {taken ? <DroppedLine fileName={taken} dropped={dropped} /> : <LoginLine status={checked} browser={browser} before={before} onLogIn={onLogIn} onSignOut={onSignOut} />}
      {(taken || browser) && (
        <button className="lnk" type="button" onClick={onChange}>
          Change
        </button>
      )}
    </div>
  );
}
