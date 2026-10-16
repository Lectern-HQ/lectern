import type { DroppedCookies } from "../api/tauri";
import { Icon } from "./Icons";

/** Props of {@link DroppedLine}. */
interface Props {
  /** What Rust found in the dropped file for the link; `undefined` while checking. */
  dropped: DroppedCookies | null | undefined;
  /** Stops using the dropped file. */
  onRemove: () => void;
}

/** "Using cookies.txt for mediaserver.unige.ch", or that it has no login for the site. */
export function DroppedLine({ dropped, onRemove }: Props) {
  if (!dropped) return <span>Checking the cookies.txt…</span>;
  const found = dropped.count > 0;
  return (
    <>
      <Icon name={found ? "lock" : "warning"} small />
      <span>
        {found
          ? `Using ${dropped.fileName} for ${dropped.host}`
          : `${dropped.fileName} has no login for ${dropped.host}`}
      </span>
      <button className="lnk" type="button" onClick={onRemove}>
        Remove
      </button>
    </>
  );
}
