import { useState } from "react";

import { checkLink, signOutInside, type LinkCheck } from "../api/tauri";
import { useLoaded } from "./useLoaded";

/** Wait this long after the last key before checking the link. */
export const LINK_CHECK_DELAY_MS = 400;

/** A link's check, and the ways to do it again. */
export interface LinkCheckState {
  /** `undefined` while checking (or with no link), `null` when the check failed: the job
   *  reports the reason if the user goes ahead. */
  check: LinkCheck | null | undefined;
  /** Checks the link again, once another login applies. */
  checkAgain: () => void;
  /** Forgets the logins made inside the app, then checks the link again. */
  signOut: () => void;
}

/** Loads the check of the link in `key` (`<revision>\n<link>`). */
function loadCheck(key: string): Promise<LinkCheck> {
  return checkLink(key.slice(key.indexOf("\n") + 1));
}

/** Whether `link` can be used and which login a job would use, checked again once `logins`, how
 *  many were made elsewhere, changes. */
export function useLinkCheck(link: string, logins: number): LinkCheckState {
  const [revision, setRevision] = useState(0);
  const check = useLoaded(link ? `${revision + logins}\n${link}` : undefined, loadCheck, LINK_CHECK_DELAY_MS);
  const checkAgain = () => setRevision((r) => r + 1);
  // A sign out that failed leaves the login, which the line under the link then still shows.
  const signOut = () => void signOutInside().then(checkAgain, checkAgain);
  return { check, checkAgain, signOut };
}
