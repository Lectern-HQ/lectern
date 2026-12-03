/**
 * The system the app runs on, and the words that differ on it: the one place the window
 * tells macOS from Windows. Rust names the system once at start (`platform` in
 * `app/src-tauri/src/commands/platform.rs`); until then, and on any other answer, macOS.
 */

import { APP_NAME } from "./messages";

/** The systems Lectern words differently. */
export type Platform = "macos" | "windows";

/** The system the app runs on, set once before the window is drawn. */
let current: Platform = "macos";

/** Keeps the system Rust named (`macos`, `windows`), before the window is drawn. */
export function setPlatform(name: string): void {
  current = name === "windows" ? "windows" : "macos";
}

/** Whether the app runs on Windows. */
export function onWindows(): boolean {
  return current === "windows";
}

/** The button that shows a transcript's file in the system's file manager. */
export function showInFolderLabel(): string {
  return onWindows() ? "Show in folder" : "Show in Finder";
}

/** What its owner calls this computer: `Mac`, or `PC` on Windows. */
export function computerName(): string {
  return onWindows() ? "PC" : "Mac";
}

/** What Windows does instead of the Keychain and Full Disk Access, said once on the first run. */
export const WINDOWS_LOGINS = `Windows protects your browsers' logins for your account, so nothing asks for permission, but Chrome and Edge lock theirs: for those, export a cookies.txt and drop it on ${APP_NAME}.`;
