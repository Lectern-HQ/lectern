/** The calls for updates of the app. */

import { invoke } from "@tauri-apps/api/core";

import type { ModelProgress } from "./models";
import { invokeStreaming } from "./streaming";

/** Why checking for or installing an update failed (`UpdateProblem` in `updates.rs`). */
export type UpdateProblem = "offline" | "cannotVerify" | "cannotReplace" | "other";

/** What Rust says about updates of the app (`UpdateStatus` in `updates.rs`). */
export type UpdateStatus =
  | { kind: "notSetUp" | "upToDate" }
  | {
      kind: "available";
      /** The newer version, for example `0.2.0`. */
      version: string;
    }
  | {
      kind: "failed";
      /** Why the check failed. */
      problem: UpdateProblem;
    };

/** Whether a newer version is published. Asks nothing online while updates are not set up. */
export function checkUpdate(): Promise<UpdateStatus> {
  return invoke<UpdateStatus>("check_update");
}

/** Has Rust download, check and install the newer version; `onProgress` receives the bytes so
 *  far. The app restarts when it is done; rejects with a failure. */
export function installUpdate(onProgress: (progress: ModelProgress) => void): Promise<void> {
  return invokeStreaming<void, ModelProgress>("install_update", {}, "onProgress", onProgress);
}
