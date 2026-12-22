/**
 * Why a job stopped (`JobFailure` in `app/src-tauri/src/job/failure.rs`), and what the window
 * says about it. The words and whether Retry is offered come from `app/shared/failures.json`,
 * the list the Rust side's kinds are tested against.
 */

import shared from "../../shared/failures.json";
import type { UpdateProblem } from "../api/tauri";
import { fieldsOf, fill, PHRASES, sentence } from "./messages";
import type { Step } from "./model";
import { formatBytes } from "./units";

/** Why a job stopped, tagged by `kind`, as the Rust side sends it. */
export type JobFailure =
  | {
      kind: "notLoggedIn";
      /** The lecture's site. */
      host: string;
      /** The browser to log in with, or null when none could be suggested. */
      browser: string | null;
      /** Browsers that could not be checked, apart from those below. */
      unreadable: string[];
      /** Browsers Lectern can check only with Full Disk Access. */
      needsAccess: string[];
    }
  | {
      kind: "needsAccess" | "browserOpen" | "appBound" | "keychainDenied";
      /** The browser logged in to the site. */
      browser: string;
    }
  | {
      kind: "notLoggedInInside";
      /** The browser the login inside the app replaces, or null when no browser's could be used. */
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
  /** The failed step's short reason, for example "Login expired". */
  readonly step?: string;
  /** The ways out the banner offers next to Retry, in order, if any. */
  readonly actions?: readonly string[];
  /** Words used for a field the failure leaves empty, for example "your browser". */
  readonly defaults?: Readonly<Record<string, string>>;
  /** Whether trying again may help, so the screen offers Retry. */
  readonly retry: boolean;
  /** Whether the user cannot fix it inside the app, so it is shown as an error; else a warning. */
  readonly error?: boolean;
}

/** A way out of a failure besides Retry: another browser, or logging in inside the app. */
export type FailureAction = "chooseBrowser" | "logInInside";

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

/** The title, sentences and Retry choice for `failure`. */
export function failureMessage(failure: JobFailure): FailureMessage {
  const text = byKind(failure.kind) ?? byKind("other")!;
  const value = (field: string) => fieldText(failure, field) || text.defaults?.[field] || PHRASES[field] || "";
  const body = text.body.replace(OPTIONAL, (_, part: string) =>
    fieldsOf(part).every((field) => value(field)) ? part : "",
  );
  return {
    title: fill(text.title, value),
    body: sentence(fill(body, value)),
    retry: text.retry,
    error: text.error ?? false,
    step: text.step,
    actions: (text.actions ?? []) as readonly FailureAction[],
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
