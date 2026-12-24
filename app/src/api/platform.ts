/** The call that names the system. */

import { invoke } from "@tauri-apps/api/core";

/** The system the app runs on, as Rust names it (`macos`, `windows`). */
export function platform(): Promise<string> {
  return invoke<string>("platform");
}
