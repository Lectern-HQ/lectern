import type { UpdateProblem } from "../api/tauri";
import type { Updates } from "../hooks/useUpdate";
import { APP_NAME } from "./messages";
import { onWindows } from "./platform";

/** What the update notice and Settings say about a published version. */
export interface UpdateView {
  /** `warn` once an install failed, `info` otherwise. */
  tone: "info" | "warn";
  /** The first line, naming the version. */
  title: string;
  /** The line under it. */
  body: string;
  /** The download's share done, from 0 to 1, while installing. */
  share?: number;
  /** The button's label, or nothing while installing or when trying again cannot help. */
  action?: "Install and restart" | "Try again";
  /** Whether to offer the website's download, for a copy that cannot update itself. */
  download?: boolean;
}

/** The website's download section, as the words name it. */
export const SITE = "lecternstudy.com";

/** What to do about `problem`, in a sentence or two (#340). */
export function problemAdvice(problem: UpdateProblem): string {
  const download = `download the latest version from ${SITE}`;
  switch (problem) {
    case "offline":
      return "Check your internet connection, then try again.";
    case "cannotVerify":
      return `This copy of ${APP_NAME} cannot update itself.`;
    case "cannotReplace":
      return onWindows()
        ? `${APP_NAME} could not start the update's installer. Try again, or ${download}.`
        : `${APP_NAME} cannot replace itself where it is. Move ${APP_NAME} to your Applications folder and open it from there, or ${download}.`;
    case "other":
      return `Something went wrong. Try again later, or ${download}.`;
  }
}

/** Whether trying again can help with `problem`: not for a copy that cannot check updates. */
function retries(problem: UpdateProblem): boolean {
  return problem !== "cannotVerify";
}

/** Whether to offer the website's download for `problem`: for all but a connection problem. */
export function offersDownload(problem: UpdateProblem | undefined): boolean {
  return problem !== undefined && problem !== "offline";
}

/** A version as the window names it: `Lectern 0.2.0`. */
export function versionName(version: string): string {
  return `${APP_NAME} ${version}`;
}

/** What to show for `version` as the install stands in `updates`: available, downloading, or failed.
 *  While lectures run (`waits`), nothing installs it: the restart would stop them. */
export function updateView(updates: Updates, version: string, waits: boolean = false): UpdateView {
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
  const later = waits ? " It can be installed once your lectures are done." : "";
  if (problem) {
    return {
      tone: "warn",
      title: `${name} could not be installed`,
      body: `${problemAdvice(problem)} ${APP_NAME} keeps working with the version you have.${retries(problem) ? later : ""}`,
      action: retries(problem) && !waits ? "Try again" : undefined,
      download: offersDownload(problem),
    };
  }
  return {
    tone: "info",
    title: `${name} is available`,
    body: `${restarts}${later}`,
    action: waits ? undefined : "Install and restart",
  };
}

/** Why the last check failed, as `status` stands: Rust's problem, `other` when Rust did not
 *  answer, nothing when it did not fail. */
export function checkProblem(status: Updates["status"]): UpdateProblem | undefined {
  if (status === null) return "other";
  return status?.kind === "failed" ? status.problem : undefined;
}

/** What Settings says under this version about the last check, as `status` stands: checking,
 *  failed and why, or up to date. Nothing beside a newer version, which has its own notice. */
export function checkNote(status: Updates["status"]): string | undefined {
  if (status === undefined) return "Checking for updates…";
  const problem = checkProblem(status);
  if (problem) return `${APP_NAME} could not check for updates. ${problemAdvice(problem)}`;
  return status?.kind === "upToDate" ? "Up to date" : undefined;
}

/** The button beside it: Try again after a failure, Check again beside a newer version, Check
 *  for updates otherwise. */
export function checkLabel(status: Updates["status"]): string {
  if (checkProblem(status)) return "Try again";
  return status?.kind === "available" ? "Check again" : "Check for updates";
}
