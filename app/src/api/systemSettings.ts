/** The call that opens the system's settings. */

import { invoke } from "@tauri-apps/api/core";

/** Has Rust open System Settings on Privacy & Security, Full Disk Access; the window never
 *  passes a link. Rejects with the reason when it cannot, for example on another system. */
export function openFullDiskAccessSettings(): Promise<void> {
  return invoke("open_full_disk_access_settings");
}
