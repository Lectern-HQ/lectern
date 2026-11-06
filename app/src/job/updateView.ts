import type { Updates } from "../hooks/useUpdate";
import { APP_NAME, APP_VERSION } from "./messages";
import { formatDay } from "./units";

/** What the update banner and the Settings card say about a published version. */
export interface UpdateView {
  /** `warn` once an install failed, `info` otherwise. */
  tone: "info" | "warn";
  /** The first line, naming the version. */
  title: string;
  /** The line under it. */
  body: string;
  /** The download's share done, from 0 to 1, while installing. */
  share?: number;
  /** The button's label, or nothing while installing. */
  action?: "Install and restart" | "Retry";
}

/** A version as the window names it: `Lectern 0.2.0`. */
export function versionName(version: string): string {
  return `${APP_NAME} ${version}`;
}

/** What to show for `version` as the install stands in `updates`: available, downloading, or failed. */
export function updateView(updates: Updates, version: string): UpdateView {
  const { progress, problem } = updates;
  const name = versionName(version);
  const restarts = `${APP_NAME} restarts with the new version when it is installed.`;
  if (progress) {
    return {
      tone: "info",
      title: `Downloading ${name}`,
      body: restarts,
      share: progress.total ? progress.done / progress.total : 0,
    };
  }
  if (problem) {
    return {
      tone: "warn",
      title: `${name} could not be installed`,
      body: `Check your internet connection, then retry. ${APP_NAME} keeps working with the version you have.`,
      action: "Retry",
    };
  }
  return {
    tone: "info",
    title: `${name} is available`,
    body: restarts,
    action: "Install and restart",
  };
}

/** What the Settings card says about the last check, as `status` in `updates` stands: checking,
 *  failed, or the version this is, up to date or with a newer one published. */
export function checkMessage(status: Updates["status"]): string {
  if (status === undefined) return "Checking for updates...";
  if (status === null) return `${APP_NAME} could not check for updates. Check your internet connection, then try again.`;
  const current = versionName(APP_VERSION);
  return status.kind === "available" ? current : `${current} is up to date.`;
}

/** The Settings card's button as `status` stands: Retry after a failure, Check again beside a
 *  newer version, Check for updates otherwise. */
export function checkLabel(status: Updates["status"]): string {
  if (status === null) return "Retry";
  return status?.kind === "available" ? "Check again" : "Check for updates";
}

/** The length of `14:02` at the start of `Date.toTimeString()`. */
const CLOCK_LENGTH = 5;

/** When the last check answered, as the Settings card says it: `Last checked today at 14:02.`,
 *  or with its day once that is not `now`'s. */
export function checkedLine(at: Date, now: Date): string {
  const clock = at.toTimeString().slice(0, CLOCK_LENGTH);
  if (at.toDateString() === now.toDateString()) return `Last checked today at ${clock}.`;
  const day = formatDay(`${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`);
  return `Last checked on ${day} at ${clock}.`;
}
