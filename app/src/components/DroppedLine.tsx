import type { DroppedCookies } from "../api/tauri";
import { Icon } from "./Icons";

/** Props of {@link DroppedLine}. */
interface Props {
  /** The dropped file's name. */
  fileName: string;
  /** What Rust found in it for the link; `undefined` while checking or before a link. */
  dropped: DroppedCookies | null | undefined;
}

/** "Using cookies.txt for mediaserver.unige.ch", or that it has no login for the site. */
export function DroppedLine({ fileName, dropped }: Props) {
  const empty = dropped && dropped.count === 0;
  return (
    <>
      <span className={empty ? "tone-warn" : undefined}>
        <Icon name={empty ? "warning" : "file"} small />
      </span>
      <span>
        {!dropped && `Using ${fileName}`}
        {dropped && !empty && `Using ${dropped.fileName} for ${dropped.host}`}
        {empty && `${dropped.fileName} has no login for ${dropped.host}`}
      </span>
    </>
  );
}
