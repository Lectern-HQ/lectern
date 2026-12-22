/**
 * Why a job stopped (`JobFailure` in `app/src-tauri/src/job/failure.rs`), and what the window
 * says about it. The words and the buttons come from `app/shared/failures.json`,
 * the list the Rust side's kinds are tested against.
 */

import shared from "../../shared/failures.json";
import type { UpdateProblem } from "../api/tauri";
import { PHRASES, fieldsOf, fill, phrase, sentence } from "./messages";
import type { Step } from "./model";
import { formatBytes } from "./units";

/** Why a job stopped, tagged by `kind`, as the Rust side sends it. */
export type JobFailure =
  | {
      kind: "notLoggedIn";
      /** The lecture's site. */
      host: string;
      /** The browser the user chose, whose login the app reads. */
      browser: string | null;
      /** That browser, if it could not be checked, apart from the reason below. */
      unreadable: string[];
      /** That browser, if the app can check it only with Full Disk Access. */
      needsAccess: string[];
    }
  | {
      kind: "needsAccess" | "browserOpen" | "appBound" | "keychainDenied";
      /** The browser logged in to the site. */
      browser: string;
    }
  | {
      kind: "notLoggedInInside";
      /** The browser that was to be read but could not be, or null when no browser is read. */
      browser: string | null;
    }
  | {
      kind: "sessionExpired";
      /** The browser whose login has expired. */
      browser: string;
    }
  | {
      kind:
        | "unsupportedSite"
        | "protectedStream"
        | "unsupportedStream"
        | "diskFull"
        | "processorTooOld"
        | "modelMissing"
        | "noPlan"
        | "cancelled"
        | "insideLoginExpired";
    }
  | {
      kind: "tooBig";
      /** The largest file the app downloads, in bytes. */
      maxBytes: number;
    }
  | {
      kind: "tooLong";
      /** The longest recording the app transcribes, in hours. */
      maxHours: number;
    }
  | {
      kind: "updateFailed";
      /** Why the update could not be checked or installed. */
      problem: UpdateProblem;
    }
  | {
      kind: "modelDownloadFailed";
      /** What happened, in words without any link. */
      detail: string;
    }
  | {
      kind: "notEnoughSpace";
      /** Bytes the speech model's download or the recording's audio needs, with a margin. */
      neededBytes: number;
      /** Bytes free. */
      freeBytes: number;
    }
  | {
      kind: "toolMissing";
      /** The missing program, for example `ffmpeg`. */
      tool: string;
    }
  | {
      /** `notFound`: the site has no such page or recording; shown as `other` is. */
      kind: "notFound" | "other";
      /** What happened, in words from the step that failed. */
      detail: string;
      /** Whether a job had started and the files it made are known to be deleted; the window's
       *  own errors have none. */
      filesDeleted?: boolean;
    };

/** One entry of `app/shared/failures.json`. */
interface FailureText {
  /** The failure's kind. */
  readonly kind: string;
  /** The banner's first line, with `{field}` filled as in the body. */
  readonly title: string;
  /**
   * The explanation, with `{field}` filled from the failure. A part in `[...]` is left out
   * when a field in it is empty.
   */
  readonly body: string;
  /** The shared phrase said after the body only when the job's files are known to be deleted. */
  readonly after?: string;
  /** The failed step's short reason, for example "Login expired". */
  readonly step?: string;
  /** What the user can do, in order, the main one first. */
  readonly buttons: readonly { readonly action: string; readonly label: string }[];
  /** Words used for a field the failure leaves empty, for example "your browser". */
  readonly defaults?: Readonly<Record<string, string>>;
  /** Whether the user cannot fix it inside the app, so it is shown as an error; else a warning. */
  readonly error?: boolean;
}

/** What a failure's button does. `logIn` opens the site inside the app and then goes on;
 *  `useBrowserLogin` turns that setting on, and `useAnotherBrowser` goes to its list of browsers. */
export type FailureButtonAction =
  | "logIn"
  | "useBrowserLogin"
  | "useAnotherBrowser"
  | "openSystemSettings"
  | "pasteLink"
  | "tryAgain"
  | "downloadApp"
  | "downloadModel"
  | "backToLectures";

/** One button of a failure. */
export interface FailureButton {
  /** What it does. */
  action: FailureButtonAction;
  /** Its words. The window adds the size to `downloadModel`'s. */
  label: string;
}

/** A way out of a failure besides Retry: another browser, or logging in inside the app. */
export type FailureAction = "chooseBrowser" | "logInInside";

/** The buttons {@link FailureMessage.actions} names, for the banner that still draws those. */
const BANNER_ACTIONS: Partial<Record<FailureButtonAction, FailureAction>> = {
  logIn: "logInInside",
  useAnotherBrowser: "chooseBrowser",
};

/** What the window shows for a failure. */
export interface FailureMessage {
  /** The banner's first line. */
  title: string;
  /** The explanation, as full sentences. */
  body: string;
  /** Whether the screen offers Retry. */
  retry: boolean;
  /** Whether it is shown as an error (the user cannot fix it inside the app), not a warning. */
  error: boolean;
  /** The failed step's short reason, if the list has one. */
  step?: string;
  /** What the user can do, in order, the main one first. */
  buttons: readonly FailureButton[];
  /** The ways out offered next to Retry, in order; none for most failures. */
  actions: readonly FailureAction[];
}

/** Every failure's words, from the shared list. */
const TEXTS: readonly FailureText[] = shared;

/** A part of a body left out when one of its fields is empty. */
const OPTIONAL = /\[([^\]]*)\]/g;

/** The failure the Rust side sent, or `other` for anything that is not one (no kind). */
export function toFailure(error: unknown): JobFailure {
  if (typeof error === "object" && error !== null && "kind" in error && byKind(String(error.kind))) {
    return error as JobFailure;
  }
  const detail = typeof error === "string" ? error : error instanceof Error ? error.message : "";
  return { kind: "other", detail };
}

/** The title, sentences and buttons for `failure`. */
export function failureMessage(failure: JobFailure): FailureMessage {
  const text = byKind(failure.kind) ?? byKind("other")!;
  const value = (field: string) => fieldText(failure, field) || text.defaults?.[field] || PHRASES[field] || "";
  const body = text.body.replace(OPTIONAL, (_, part: string) =>
    fieldsOf(part).every((field) => value(field)) ? part : "",
  );
  const buttons = text.buttons.map(({ action, label }) => ({ action: action as FailureButtonAction, label: fill(label, value) }));
  const after = "filesDeleted" in failure && failure.filesDeleted && text.after ? ` ${phrase(text.after)}` : "";
  return {
    title: fill(text.title, value),
    body: sentence(fill(body, value)) + after,
    buttons,
    retry: buttons.some(({ action }) => action === "tryAgain"),
    error: text.error ?? false,
    step: text.step,
    actions: buttons.flatMap(({ action }) => BANNER_ACTIONS[action] ?? []),
  };
}

/** The steps with the failed one's line saying where it stopped and why, as the design
 *  writes it: `Stopped at 8%, not enough disk space`. */
export function withFailureReason(steps: readonly Step[], failure: JobFailure | undefined): readonly Step[] {
  if (!failure) return steps;
  const reason = failureMessage(failure).step;
  return steps.map((step) => (step.state === "failed" ? { ...step, detail: stoppedLine(step, reason) } : step));
}

/** Where a step stopped, if it had started measuring, then the reason; else its own line. */
function stoppedLine(step: Step, reason: string | undefined): string | undefined {
  const share = step.progress ?? 0;
  const at = share > 0 && share < 1 ? `Stopped at ${Math.round(share * 100)}%` : undefined;
  if (at && reason) return `${at}, ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`;
  return at ?? reason ?? step.detail;
}

/** The shared list's entry for `kind`, if it has one. */
function byKind(kind: string): FailureText | undefined {
  return TEXTS.find((t) => t.kind === kind);
}

/** A field of the failure as words: lists joined with commas, sizes (`...Bytes`) in MB or
 *  GB, other numbers as they are, missing fields empty. */
function fieldText(failure: JobFailure, field: string): string {
  const raw: unknown = (failure as Record<string, unknown>)[field];
  if (Array.isArray(raw)) return raw.join(", ");
  if (typeof raw === "number") return field.endsWith("Bytes") ? formatBytes(raw) : String(raw);
  return typeof raw === "string" ? raw : "";
}
