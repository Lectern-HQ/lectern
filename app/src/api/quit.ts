/** The calls for quitting the app. */

import { invoke } from "@tauri-apps/api/core";

import { invokeStreaming } from "./streaming";

/**
 * Calls `onRequest` each time the user wants to quit while work runs (Cmd+Q, or closing
 * the window on Windows), so the window can ask first. Called once, at start.
 */
export function watchQuit(onRequest: () => void): Promise<void> {
  return invokeStreaming<void, null>("watch_quit", {}, "onRequest", onRequest);
}

/** Quits the app; the quit stops the running work and removes its files. */
export function quitApp(): Promise<void> {
  return invoke("quit_app");
}
