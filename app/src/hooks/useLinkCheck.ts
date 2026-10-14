import { useEffect, useState } from "react";

import { checkLink, type LinkCheck } from "../api/tauri";

/** Wait this long after the last key before checking the link. */
export const LINK_CHECK_DELAY_MS = 400;

/**
 * Whether `link` can be used and which browser is logged in to its site. `undefined` while
 * checking (or with no link), `null` when the check failed: the job reports the reason if
 * the user goes ahead.
 */
export function useLinkCheck(link: string | undefined): LinkCheck | null | undefined {
  const [check, setCheck] = useState<LinkCheck | null | undefined>(undefined);
  useEffect(() => {
    setCheck(undefined);
    if (!link) return;
    let current = true;
    const timer = setTimeout(() => {
      checkLink(link)
        .then((c) => current && setCheck(c))
        .catch(() => current && setCheck(null));
    }, LINK_CHECK_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [link]);
  return check;
}
