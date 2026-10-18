import { droppedCookies, type LinkCheck, type LoginStatus } from "../api/tauri";
import { DroppedLine } from "../components/DroppedLine";
import { LoginLine, UsingLogin } from "../components/LoginLine";
import type { Drops } from "../hooks/useDrops";
import { useLoaded } from "../hooks/useLoaded";

/** Props of {@link LinkLogin}. */
interface Props {
  /** The lecture's link, once usable. */
  link: string;
  /** Which browser Rust says is logged in to the link's site; `undefined` while checking. */
  status: LoginStatus | null | undefined;
  /** Files dragged onto the window, as Rust reported them. */
  drops?: Drops;
}

/** Loads what the dropped file has for the link in `key` (`<file name>\n<link>`). */
function loadDropped(key: string) {
  return droppedCookies(key.slice(key.indexOf("\n") + 1));
}

/** Which login the job will use: the dropped cookies.txt as Rust read it for the link, or
 *  the browser's. */
export function LinkLogin({ link, status, drops }: Props) {
  const taken = drops?.taken;
  const dropped = useLoaded(taken ? `${taken}\n${link}` : undefined, loadDropped);
  if (taken && drops) return <DroppedLine dropped={dropped} onRemove={drops.forget} />;
  return <LoginLine status={status} />;
}

/** Props of {@link LoginArea}. */
interface AreaProps {
  /** The lecture's link once usable, else empty. */
  link: string;
  /** Rust's check of the link: `undefined` while checking. */
  status: LinkCheck | null | undefined;
  /** Files dragged onto the window, as Rust reported them. */
  drops?: Drops;
  /** The chosen browser's name, shown before a link is pasted. */
  browser?: string;
  /** Goes to Settings to change the browser. */
  onChange?: () => void;
}

/** The main screen's login line: the chosen browser before a link is pasted, then the
 *  login the job will use, with Change unless a dropped cookies.txt is used. Nothing before
 *  a link is pasted if no browser is chosen. */
export function LoginArea({ link, status, drops, browser, onChange }: AreaProps) {
  const checked = status?.kind === "usable" ? status : status && null;
  if (!link && !browser) return null;
  return (
    <div className="quiet-line login-line" aria-live="polite">
      {link ? <LinkLogin link={link} status={checked} drops={drops} /> : browser && <UsingLogin browser={browser} />}
      {!drops?.taken && browser && onChange && (
        <button className="lnk" type="button" onClick={onChange}>
          Change
        </button>
      )}
    </div>
  );
}
