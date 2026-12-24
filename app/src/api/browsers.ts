/** The calls about a pasted link and the browsers whose login the app can read. */

import { invoke } from "@tauri-apps/api/core";

/** Which login a job would use for a link (`LoginCase` in `app/src-tauri/src/steps/session.rs`).
 *  A login found means a cookie for the site exists, not that the site still accepts it. */
export type LoginCase =
  /** The user will log in inside the app. */
  | { kind: "willLogIn" }
  /** The app holds a login made inside it for the site. */
  | { kind: "signedIn" }
  | {
      /** The chosen browser has a login for the site. */
      kind: "browserFound";
      /** The browser's name. */
      browser: string;
      /** Whether macOS may ask first if the app may use the browser's key. A job reads the
       *  browser first even after a login made inside, so to spare the user that question,
       *  "Log in here" must call `useBrowserLogin(false)`, then `logInInside`. */
      asksForKey: boolean;
    }
  | {
      /** The chosen browser has no login for the site. */
      kind: "browserNotFound";
      /** The browser's name. */
      browser: string;
    }
  | {
      /** The chosen browser cannot be checked before the job reads it. */
      kind: "browserNotChecked";
      /** The browser's name. */
      browser: string;
      /** Whether macOS lets the app read it only with Full Disk Access. */
      needsAccess: boolean;
    };

/** Which login a job would use for a lecture's site. */
export interface LoginStatus {
  /** The lecture's site, for example `mediaserver.unige.ch`. */
  host: string;
  /** Which case it is. */
  login: LoginCase;
}

/**
 * Whether a pasted link can be used, decided on the Rust side with the cookie library's
 * rules (`LinkCheck` in `app/src-tauri/src/steps/session.rs`); the window has none of its own.
 */
export type LinkCheck =
  | ({ kind: "usable" } & LoginStatus)
  | {
      kind: "unusable";
      /** Why, as a kind the window words. */
      problem: LinkProblem;
    };

/** Why a pasted link cannot be used (`LinkProblem` in `app/src-tauri/src/steps/session.rs`):
 *  text that is no web address, or an address the cookie library refuses, with its reason. */
export type LinkProblem =
  | { kind: "notALink" }
  | {
      kind: "refused";
      /** The library's reason, for example "only https links are accepted". */
      reason: string;
    };

/** One installed browser the user can choose. */
export interface BrowserOption {
  /** The stable id the choice is saved under, for example `dia`. */
  id: string;
  /** The name shown, for example `Google Chrome`. */
  name: string;
  /** Whether macOS protects the browser's data, so Lectern needs Full Disk Access. */
  fullDiskAccess: boolean;
}

/** The browser the user chose, and the ones the app can read here to choose from. */
export interface BrowserChoice {
  /** The chosen browser's id, or null when none that can be read was chosen. */
  chosen: string | null;
  /** The browsers, in the catalog's order. */
  browsers: BrowserOption[];
}

/** Whether the app reads a browser's login instead of the one made inside it (`BrowserLogin`
 *  in `commands/browsers.rs`). */
export interface BrowserLogin {
  /** Whether it does; off unless the user turned it on. */
  on: boolean;
  /** The browsers it can read here and the chosen one, or null while it is off. Without any,
   *  the user still logs in inside the app. */
  choice: BrowserChoice | null;
  /** Whether to say, after an update, that the app no longer reads the user's browser, until
   *  they answer: OK is `useBrowserLogin(false)`, Keep using my browser `useBrowserLogin(true)`. */
  noticeDue: boolean;
}

/** The last lecture site and which browsers have a login for it (`SiteLogins` in Rust). */
export interface SiteLogins {
  /** The last lecture site's host name, or null before the first job. */
  site: string | null;
  /** The ids of the browsers with a login for it. */
  loggedIn: string[];
}

/** Whether `link` can be used, and which login its job would use. Looks at a browser only while
 *  the user has the app read one, and then reads no cookie values. */
export function checkLink(link: string): Promise<LinkCheck> {
  return invoke<LinkCheck>("check_link", { link });
}

/** Saves the browser the user chose, by its id, and returns the setting as Rust now has it. */
export function chooseBrowser(id: string): Promise<BrowserLogin> {
  return invoke<BrowserLogin>("choose_browser", { id });
}

/** Whether the app reads a browser's login, and which browser. No dialog; looks at no browser
 *  while it is off. */
export function browserLogin(): Promise<BrowserLogin> {
  return invoke<BrowserLogin>("browser_login");
}

/** Saves whether the app reads a browser's login, and returns the setting as Rust now has it.
 *  Also answers the notice after an update. */
export function useBrowserLogin(on: boolean): Promise<BrowserLogin> {
  return invoke<BrowserLogin>("use_browser_login", { on });
}

/** The last lecture site and the browsers with a login for it, none while the app reads no
 *  browser. Reads no cookie values, no dialog. */
export function siteLogins(): Promise<SiteLogins> {
  return invoke<SiteLogins>("site_logins");
}
