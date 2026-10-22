import { useEffect, useState } from "react";

import { Icon } from "./Icons";

/** How long a toast stays on screen, in milliseconds. */
const TOAST_MS = 4000;

/** How an action went, for a toast. */
export interface Notice {
  /** What happened, as a whole sentence. */
  text: string;
  /** Whether it worked: a check if so, a warning sign if not. */
  ok: boolean;
}

/** A short note at the bottom of the main area saying how the last action went, such as a
 *  copy or an export. It goes away by itself; a new notice shows again, even with the same
 *  text. */
export function Toast({ notice }: { notice?: Notice }) {
  const [shown, setShown] = useState(notice);
  useEffect(() => {
    setShown(notice);
    if (!notice) return;
    const timer = setTimeout(() => setShown(undefined), TOAST_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  if (!shown) return null;
  return (
    <div className="toast" role="status">
      <Icon name={shown.ok ? "check" : "warning"} small />
      <span>{shown.text}</span>
    </div>
  );
}
