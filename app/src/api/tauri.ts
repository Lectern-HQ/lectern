/**
 * Every call the interface makes to the Rust side, in one place. The window never runs
 * programs or reads files (docs/decisions/0002-tools-run-from-rust.md).
 */

import { getName, getVersion } from "@tauri-apps/api/app";
import { Channel, invoke } from "@tauri-apps/api/core";

import type { JobEvent, Silence } from "../job/events";
import type { LanguageCode } from "../job/languages";

export interface AppInfo {
  /** From `productName` in tauri.conf.json, the only place the name is written. */
  name: string;
  version: string;
}

export interface LoginStatus {
  host: string;
  /** The browser logged in to the site, or null when none is. */
  browser: string | null;
  /** Browsers that could not be checked. */
  unreadable: string[];
}

export interface Transcript {
  title: string;
  language: string;
  silences: Silence[];
  segments: { start: number; end: number; text: string }[];
  files: { txt: string; srt: string; vtt: string; json: string };
}

export async function appInfo(): Promise<AppInfo> {
  const [name, version] = await Promise.all([getName(), getVersion()]);
  return { name, version };
}

/** Which browser is logged in to the link's site. Reads no cookie values. */
export function loginStatus(link: string): Promise<LoginStatus> {
  return invoke<LoginStatus>("login_status", { link });
}

/** Runs a job; `onEvent` receives each step event. Rejects with a message for the user. */
export function startJob(
  link: string,
  language: LanguageCode,
  onEvent: (event: JobEvent) => void,
): Promise<Transcript> {
  const channel = new Channel<JobEvent>();
  channel.onmessage = onEvent;
  return invoke<Transcript>("start_job", { link, language, onEvent: channel });
}

export function cancelJob(): Promise<void> {
  return invoke("cancel_job");
}
