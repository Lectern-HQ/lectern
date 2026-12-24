/** The calls for one transcript, and its shape. */

import { invoke } from "@tauri-apps/api/core";

import type { Silence } from "../job/view";

/** One piece of the transcript for reading (`Passage` in Rust). */
export type Passage =
  | {
      kind: "paragraph";
      /** Where it starts, in seconds. */
      start: number;
      /** `start` as the `.txt` writes it, for example `0:38:41`. */
      clock: string;
      /** What was said. */
      text: string;
    }
  | {
      kind: "break";
      /** "Break skipped, 17 min". */
      label: string;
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
  /** The saved `.txt` file's name; Rust keeps the paths. */
  fileName: string;
  /** The kept recording's file name, or null when recordings are not kept. */
  media: string | null;
  /** The transcript for reading: paragraphs and the break. */
  passages: Passage[];
  /** The `.txt` text, for Copy all. */
  text: string;
  /** The day of the job, `YYYY-MM-DD`. */
  date: string;
  /** How long the recording runs, in seconds. */
  duration: number;
  /** The folder they were saved in, as shown to the user (`~/Documents/...`). */
  folder: string;
  /** Its id in the list of lectures, when it was made, which export and Show in Finder name it by. */
  historyId: number;
  /** What did not work after the files were saved, such as keeping the recording. The transcript is saved either way. */
  warnings: string[];
}

/** A format a transcript can be exported in, from `app/shared/exports.json`. */
export type ExportFormat = string;

/**
 * Exports transcript `id` as `format`: Rust asks where with the system's save dialog, which
 * opens in Downloads. Resolves to where it went (`~/...`), or null if the user closed the dialog.
 */
export function exportTranscript(format: ExportFormat, id: number): Promise<string | null> {
  return invoke<string | null>("export_transcript", { format, id });
}

/** Shows transcript `id` selected in the Finder; Rust asks the system. Rejects with the reason. */
export function showTranscript(id: number): Promise<void> {
  return invoke("show_transcript", { id });
}
