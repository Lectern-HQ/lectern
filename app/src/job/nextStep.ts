/** What pressing Transcribe leads to. One plain function, so nothing starts by another way. */

import type { LicenceView, LinkCheck } from "../api/tauri";
import { needsVault } from "./licence";

/** What the user must do before a job can start. */
export type Step = "needsPlan" | "logIn" | "permission";

/** Whether `check` lets the user go on: a link that can be used, or one Rust could not check
 *  (`null`), whose job then says what is wrong. */
export function mayGoOn(check: LinkCheck | null | undefined): boolean {
  return check === null || check?.kind === "usable";
}

/** What comes after Transcribe: nothing yet (`wait`: no checked link, or the free lectures
 *  cannot be counted), the tick that the teacher allows it, a step first, or the job. A
 *  licence that is not loaded holds nothing back, as Rust checks it again. */
export function nextStep(
  allowed: boolean,
  licence: LicenceView | null | undefined,
  check: LinkCheck | null | undefined,
): "wait" | "tick" | Step | "start" {
  if (!mayGoOn(check) || needsVault(licence)) return "wait";
  if (!allowed) return "tick";
  if (licence?.mayTranscribe === false) return "needsPlan";
  const login = check?.kind === "usable" ? check.login : undefined;
  if (login?.kind === "willLogIn") return "logIn";
  if (login?.kind === "browserFound" && login.asksForKey) return "permission";
  return "start";
}
