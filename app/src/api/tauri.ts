/**
 * Every call the interface makes to the Rust side, in one place. The window never runs
 * programs or reads files (docs/decisions/0002-tools-run-from-rust.md).
 */

import { getName, getVersion } from "@tauri-apps/api/app";
import { Channel, invoke } from "@tauri-apps/api/core";

import type { JobEvent, Silence } from "../job/events";
import type { LanguageCode } from "../job/languages";

/** The app's name and version, as the Rust side reports them. */
export interface AppInfo {
  /** From `productName` in tauri.conf.json, the only place the name is written. */
  name: string;
  /** The app's version, for example `0.1.0`. */
  version: string;
}

/** Which browser is logged in to a lecture's site. */
export interface LoginStatus {
  /** The lecture's site, for example `mediaserver.unige.ch`. */
  host: string;
  /** The browser logged in to the site, or null when none is. */
  browser: string | null;
  /** Browsers that could not be checked. */
  unreadable: string[];
}

/**
 * Whether a pasted link can be used, decided on the Rust side with the cookie library's
 * rules (`LinkCheck` in `app/src-tauri/src/steps/session.rs`); the window has none of its own.
 */
export type LinkCheck =
  | ({ kind: "usable" } & LoginStatus)
  | {
      kind: "unusable";
      /** Why, for example "only https links are accepted". */
      problem: string;
    };

/** A finished job: what was transcribed and where it was saved. */
export interface Transcript {
  /** The lecture's title from the site. */
  title: string;
  /** The language it was transcribed in. */
  language: string;
  /** The long silences found, such as the break. */
  silences: Silence[];
  /** Each stretch of speech, with its start and end in seconds. */
  segments: { start: number; end: number; text: string }[];
  /** Where each of the four files was saved. */
  files: { txt: string; srt: string; vtt: string; json: string };
}

/** The app's name and version from the Rust side. Rejects outside the app. */
export async function appInfo(): Promise<AppInfo> {
  const [name, version] = await Promise.all([getName(), getVersion()]);
  return { name, version };
}

/** Whether `link` can be used, and which browser is logged in to its site. Reads no cookie values. */
export function checkLink(link: string): Promise<LinkCheck> {
  return invoke<LinkCheck>("check_link", { link });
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

/** Stops the running job, if any. The job's promise then rejects. */
export function cancelJob(): Promise<void> {
  return invoke("cancel_job");
}
