/** The call that opens an email to the support address. */

import { invoke } from "@tauri-apps/api/core";

/** Has Rust open a new email to the support address in the user's mail app; the window never
 *  passes a link. Rejects with the reason when it cannot. */
export function openFeedbackEmail(): Promise<void> {
  return invoke("open_feedback_email");
}
