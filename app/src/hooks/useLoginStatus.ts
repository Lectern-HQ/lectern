import { useEffect, useState } from "react";

import { loginStatus, type LoginStatus } from "../api/tauri";

/** Wait this long after the last key before asking which browser is logged in. */
export const LOGIN_CHECK_DELAY_MS = 400;

/**
 * Which browser is logged in to the site of `link`. `undefined` while checking (or with no
 * link), `null` when the check failed: the job reports the reason if the user goes ahead.
 */
export function useLoginStatus(link: string | undefined): LoginStatus | null | undefined {
  const [status, setStatus] = useState<LoginStatus | null | undefined>(undefined);
  useEffect(() => {
    setStatus(undefined);
    if (!link) return;
    let current = true;
    const timer = setTimeout(() => {
      loginStatus(link)
        .then((s) => current && setStatus(s))
        .catch(() => current && setStatus(null));
    }, LOGIN_CHECK_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [link]);
  return status;
}
