/**
 * Why a job stopped (`JobFailure` in `app/src-tauri/src/job/failure.rs`), and what the window
 * says about it. The words and the buttons come from `app/shared/failures.json`,
 * the list the Rust side's kinds are tested against.
 */

import shared from "../../shared/failures.json";
import type { UpdateProblem } from "../api/tauri";
import { PHRASES, fieldsOf, fill, phrase, sentence } from "./messages";
import { formatBytes, shownFolder } from "./units";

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
        | "insideLoginExpired";
    }
  | {
      /** `unreachable`: the lecture site could not be reached, or the connection to it was lost. */
      kind: "cancelled" | "unreachable";
      /** Whether a job had started and the files it made are known to be deleted. */
      filesDeleted?: boolean;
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
      kind: "folderUnusable";
      /** The folder transcripts are saved in, as Rust shows it (`~/Documents/...`). */
      folder: string;
    }
  | {
      kind: "toolMissing";
      /** The missing program, for example `ffmpeg`. */
      tool: string;
    }
  | {
      /** `notFound`: the site has no such page, or no recording that can be read on it. */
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
  /** The notice's first line, with `{field}` filled as in the body. */
  readonly title: string;
  /**
   * The explanation, with `{field}` filled from the failure. A part in `[...]` is left out
   * when a field in it is empty.
   */
  readonly body: string;
  /** The shared phrase said after the body only when the job's files are known to be deleted. */
  readonly after?: string;
  /** The reason in one line, where the lecture is one of the list; the body when it has none. */
  readonly short?: string;
  /** The body while more than one lecture waits, with how many as `{count}`. */
  readonly several?: string;
  /** What the user can do, in order, the main one first. */
  readonly buttons: readonly { readonly action: string; readonly label: string }[];
  /** Words used for a field the failure leaves empty, for example "your browser". */
  readonly defaults?: Readonly<Record<string, string>>;
}

/** What a failure's button does. `logIn` opens the site inside the app and then goes on;
 *  `chooseFolder` goes to Settings, where the folder for transcripts is chosen;
 *  `useBrowserLogin` and `useAnotherBrowser` go to that setting, the first as a small link under
 *  the buttons. */
export type FailureButtonAction =
  | "logIn"
  | "useBrowserLogin"
  | "useAnotherBrowser"
  | "openSystemSettings"
  | "pasteLink"
  | "tryAgain"
  | "chooseFolder"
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

/** What the window shows for a failure. */
export interface FailureMessage {
  /** The notice's first line. */
  title: string;
  /** The explanation, as full sentences. */
  body: string;
  /** The reason in one line, for the list of lectures that did not work. */
  short: string;
  /** What the user can do, in order, the main one first. */
  buttons: readonly FailureButton[];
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

/** The title, sentences and buttons for `failure`, while `count` lectures wait for it to end. */
export function failureMessage(failure: JobFailure, count = 1): FailureMessage {
  const text = byKind(failure.kind) ?? byKind("other")!;
  const value = (field: string) =>
    field === "count" ? String(count) : fieldText(failure, field) || text.defaults?.[field] || PHRASES[field] || "";
  const words = (template: string) =>
    sentence(fill(template.replace(OPTIONAL, (_, part: string) => (fieldsOf(part).every((field) => value(field)) ? part : "")), value));
  const after = "filesDeleted" in failure && failure.filesDeleted && text.after ? ` ${phrase(text.after)}` : "";
  return {
    title: fill(text.title, value),
    body: words((count > 1 && text.several) || text.body) + after,
    short: words(text.short ?? text.body),
    buttons: text.buttons.map(({ action, label }) => ({ action: action as FailureButtonAction, label: fill(label, value) })),
  };
}

/** The shared list's entry for `kind`, if it has one. */
function byKind(kind: string): FailureText | undefined {
  return TEXTS.find((t) => t.kind === kind);
}

/** A field of the failure as words: lists joined with commas, sizes (`...Bytes`) in MB or
 *  GB, other numbers as they are, the folder as the window writes it, missing fields empty. */
function fieldText(failure: JobFailure, field: string): string {
  const raw: unknown = (failure as Record<string, unknown>)[field];
  if (Array.isArray(raw)) return raw.join(", ");
  if (typeof raw === "number") return field.endsWith("Bytes") ? formatBytes(raw) : String(raw);
  if (typeof raw !== "string") return "";
  return field === "folder" ? shownFolder(raw) : raw;
}
