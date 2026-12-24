/** The calls for logging in inside the app. */

import { invoke } from "@tauri-apps/api/core";

/**
 * Opens the lecture's site in a window of the app's own for the user to log in. Resolves once that window closes: true if the app now holds
 * a login for the site, so the job can run again.
 */
export function logInInside(link: string): Promise<boolean> {
  return invoke<boolean>("log_in_inside", { link });
}

/** Forgets every login made inside the app. */
export function signOutInside(): Promise<void> {
  return invoke<void>("sign_out_inside");
}
