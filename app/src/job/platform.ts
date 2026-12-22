/**
 * The system the app runs on, and the words that differ on it: the one place the window
 * tells macOS from Windows. Rust names the system once at start (`platform` in
 * `app/src-tauri/src/commands/platform.rs`); until then, and on any other answer, macOS.
 */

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

/** What a key asks of a page's search: to open it, or to go to the next or previous match. */
export type FindKey = "open" | "next" | "previous";

/** What `event` asks of a page's search, in the system's own keys: Cmd+F, Cmd+G and
 *  Shift+Cmd+G on macOS; Ctrl+F, Ctrl+G or F3, and the same with Shift on Windows. */
export function findKey(event: KeyboardEvent): FindKey | undefined {
  const { key, shiftKey, altKey, ctrlKey, metaKey } = event;
  const [command, other] = onWindows() ? [ctrlKey, metaKey] : [metaKey, ctrlKey];
  if (altKey || other) return undefined;
  const step = shiftKey ? "previous" : "next";
  if (key === "F3" && onWindows() && !command) return step;
  if (!command) return undefined;
  if (key.toLowerCase() === "g") return step;
  return key.toLowerCase() === "f" && !shiftKey ? "open" : undefined;
}
