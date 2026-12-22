import { useState } from "react";

import { checkLink, logInInside, loginBefore, signOutInside, type InsideBefore, type LinkCheck } from "../api/tauri";
import { useLoaded } from "./useLoaded";

/** Wait this long after the last key before checking the link. */
export const LINK_CHECK_DELAY_MS = 400;

/** A link's check, and the login made inside the app for its site where Rust says it
 *  replaces the browser's. */
export interface LinkCheckState {
  /** `undefined` while checking (or with no link), `null` when the check failed: the job
   *  reports the reason if the user goes ahead. */
  check: LinkCheck | null | undefined;
  /** Before a link is checked: how the login inside stands where it replaces the browser's;
   *  null where the browser's login is read, `undefined` while loading. */
  before: InsideBefore | null | undefined;
  /** Opens the login window on the link's site; true once the app holds a login for it.
   *  False too when the window could not open. The link is checked again either way. */
  logIn: () => Promise<boolean>;
  /** Forgets the logins made inside the app, then checks the link again. */
  signOut: () => void;
  /** Runs `start` now, or once the user logged in inside the app where Rust asks for that
   *  first; not when the window closed without a login. */
  whenLoggedIn: (start: () => void) => void;
}

/** Loads the check of the link in `key` (`<revision>\n<link>`). */
function loadCheck(key: string): Promise<LinkCheck> {
  return checkLink(key.slice(key.indexOf("\n") + 1));
}

/** Loads how the login inside stands before a link; the key only reloads it. */
function loadBefore(): Promise<InsideBefore | null> {
  return loginBefore();
}

/** Whether `link` can be used and which login a job would use, checked again after a login
 *  or a sign out inside the app. */
export function useLinkCheck(link: string | undefined): LinkCheckState {
  const [revision, setRevision] = useState(0);
  const check = useLoaded(link === undefined ? undefined : `${revision}\n${link}`, loadCheck, LINK_CHECK_DELAY_MS);
  const before = useLoaded(`${revision}`, loadBefore);
  const again = () => setRevision((r) => r + 1);
  const logIn = async () => {
    if (link === undefined) return false;
    const loggedIn = await logInInside(link).catch(() => false);
    again();
    return loggedIn;
  };
  // A sign out that failed leaves the login, which the line then still shows.
  const signOut = () => void signOutInside().then(again, again);
  const whenLoggedIn = (start: () => void) => {
    if (!mustLogInInside(check)) return start();
    void logIn().then((loggedIn) => loggedIn && start());
  };
  return { check, before, logIn, signOut, whenLoggedIn };
}

/** Whether Rust says the user must log in inside the app before a job for this link. */
function mustLogInInside(check: LinkCheck | null | undefined): boolean {
  return check?.kind === "usable" && check.inside === "offer";
}
