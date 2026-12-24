/** The calls for the transcripts made before. */

import { invoke } from "@tauri-apps/api/core";

import type { Transcript } from "./transcript";

/** One transcript made before, as the home page lists it (`Row` in `history.rs`). No path. */
export interface HistoryRow {
  /** Its id, to open or delete it. */
  id: number;
  /** The lecture's title. */
  title: string;
  /** The language code it was made in. */
  language: string;
  /** The day it was made, `YYYY-MM-DD`. */
  date: string;
  /** How long the recording runs, in seconds. */
  duration: number;
}

/** A folder with transcripts Rust cannot read (`Unread` in `history/mod.rs`). */
export interface UnreadFolder {
  /** The folder, as Rust shows it (`~/Documents/...`). */
  folder: string;
  /** Whether the system refuses the app the folder; else it is not there. */
  refused: boolean;
}

/** The transcripts made before, newest first; one whose files are gone is left out. */
export function historyRows(): Promise<HistoryRow[]> {
  return invoke<HistoryRow[]>("history_rows");
}

/** The folders whose transcripts {@link historyRows} leaves out, as Rust cannot read them. */
export function unreadFolders(): Promise<UnreadFolder[]> {
  return invoke<UnreadFolder[]>("unread_folders");
}

/** The transcript with `id`, read back by Rust. */
export function openHistory(id: number): Promise<Transcript> {
  return invoke<Transcript>("open_history", { id });
}

/** Deletes the transcript with `id` (its four files; a kept recording stays). Resolves to the rows left. */
export function deleteHistory(id: number): Promise<HistoryRow[]> {
  return invoke<HistoryRow[]>("delete_history", { id });
}
