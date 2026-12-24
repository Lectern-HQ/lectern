/** The call that stops the running work. */

import { invoke } from "@tauri-apps/api/core";

/** Stops the running download of the model or an update, whose promise then rejects, or the whole
 *  list of lectures: every one not done yet stays in it. */
export function cancelJob(): Promise<void> {
  return invoke("cancel_job");
}
