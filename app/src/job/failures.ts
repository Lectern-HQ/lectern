/**
 * Why a job stopped (`JobFailure` in `app/src-tauri/src/job/failure.rs`), and what the window
 * says about it. The words and whether Retry is offered come from `app/shared/failures.json`,
 * the list the Rust side's kinds are tested against.
 */

import shared from "../../shared/failures.json";
import { fieldsOf, fill, PHRASES, sentence } from "./messages";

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
      kind: "sessionExpired";
      /** The browser whose login has expired. */
      browser: string;
    }
  | { kind: "unsupportedSite" | "protectedStream" | "diskFull" | "modelMissing" | "cancelled" | "cookiesFileExpired" }
  | {
      kind: "notInCookiesFile";
      /** The lecture's site. */
      host: string;
    }
  | {
      kind: "cookiesFileUnusable";
      /** Why, never the file's content. */
      detail: string;
    }
  | {
      kind: "modelDownloadFailed";
      /** What happened, in words without any link. */
      detail: string;
    }
  | {
      kind: "toolMissing";
      /** The missing program, for example `ffmpeg`. */
      tool: string;
    }
  | {
      kind: "other";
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
  /** Words used for a field the failure leaves empty, for example "your browser". */
  readonly defaults?: Readonly<Record<string, string>>;
  /** Whether trying again may help, so the screen offers Retry. */
  readonly retry: boolean;
  /** Whether the user cannot fix it inside the app, so it is shown as an error; else a warning. */
  readonly error?: boolean;
}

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
  };
}

/** The shared list's entry for `kind`, if it has one. */
function byKind(kind: string): FailureText | undefined {
  return TEXTS.find((t) => t.kind === kind);
}

/** A field of the failure as words: lists joined with commas, missing fields empty. */
function fieldText(failure: JobFailure, field: string): string {
  const raw: unknown = (failure as Record<string, unknown>)[field];
  if (Array.isArray(raw)) return raw.join(", ");
  return typeof raw === "string" ? raw : "";
}
