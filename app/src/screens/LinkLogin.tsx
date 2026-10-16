import { droppedCookies, type LoginStatus } from "../api/tauri";
import { DroppedLine } from "../components/DroppedLine";
import { LoginLine } from "../components/LoginLine";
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
