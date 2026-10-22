import type { Updates } from "../hooks/useUpdate";
import { APP_NAME } from "./messages";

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

/** What to show for `version` as the install stands in `updates`: available, downloading, or failed. */
export function updateView(updates: Updates, version: string): UpdateView {
  const { progress, problem } = updates;
  const name = `${APP_NAME} ${version}`;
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
