import { useCallback, useState } from "react";

import {
  deleteHistory,
  historyRows,
  openHistory,
  unreadFolders,
  type ExportFormat,
  type HistoryRow,
  type Transcript,
  type UnreadFolder,
} from "../api/tauri";
import type { ToastNote } from "../components/Toast";
import { sentence } from "../job/messages";
import { useSaved } from "./useSaved";
import { useTranscriptActions } from "./useTranscriptActions";

/** What Rust read: the lectures, and the folders with more of them that it could not read. */
interface Read {
  /** The lectures, newest first. */
  rows: HistoryRow[];
  /** The folders that could not be read. */
  unread: UnreadFolder[];
}

/** Has Rust read every folder, then say which it could not: one after the other, so macOS asks
 *  for a folder once. */
async function readLectures(): Promise<Read> {
  const rows = await historyRows();
  return { rows, unread: await unreadFolders() };
}

/** The lectures transcribed before, as Rust lists them, and what the user can do with one. */
export interface History {
  /** The lectures, newest first; `undefined` while loading, `null` if they could not be read. */
  rows: HistoryRow[] | null | undefined;
  /** The folders whose lectures are missing from `rows`, as Rust could not read them. */
  unread: UnreadFolder[];
  /** Why opening or deleting one failed, as a sentence. */
  problem?: string;
  /** How the last copy, export or Show in Finder went, for the toast. */
  notice?: ToastNote;
  /** Opens a transcript for reading. */
  open: (id: number) => void;
  /** Copies a transcript's text. */
  copy: (id: number) => void;
  /** Has Rust export a transcript as `format`. */
  exportAs: (id: number, format: ExportFormat) => void;
  /** Has Rust show a transcript's file in the Finder, or Explorer on Windows. */
  show: (id: number) => void;
  /** Has Rust delete a transcript's files; the list shows what Rust says is left. */
  remove: (id: number) => void;
  /** Reads the list from Rust again, after it could not be read. */
  reload: () => void;
  /** Reads it again while it shows, once a lecture was added. */
  refresh: () => void;
}

/** The lectures from Rust, each named by its id, never by a path. Open calls `onRead` with
 *  the transcript Rust read back, and a deleted one is told to `onRemoved`. */
export function useHistory(onRead: (transcript: Transcript) => void, onRemoved: (id: number) => void): History {
  const [reads, setReads] = useState(0);
  const { value, save } = useSaved(`history ${reads}`, readLectures);
  const unread = value?.unread ?? [];
  const [problem, setProblem] = useState<string>();
  const { notice, copy, exportAs, show } = useTranscriptActions();
  const report = (reason: unknown) => setProblem(sentence(reason));
  const refresh = useCallback(
    () => void save(readLectures()).then((reason) => reason !== undefined && setProblem(sentence(reason))),
    [save],
  );
  /** Has Rust read transcript `id` back, then calls `then` with it. */
  const read = (id: number, then: (transcript: Transcript) => void) => {
    setProblem(undefined);
    openHistory(id).then(then, report);
  };
  const remove = (id: number) => {
    setProblem(undefined);
    const left = deleteHistory(id).then((rows) => ({ rows, unread }));
    void save(left).then((reason) => (reason === undefined ? onRemoved(id) : report(reason)));
  };
  return {
    rows: value && value.rows,
    unread,
    problem,
    notice,
    open: (id) => read(id, onRead),
    copy: (id) => read(id, (transcript) => copy(transcript.text)),
    exportAs: (id, format) => exportAs(format, id),
    show,
    remove,
    reload: () => setReads((n) => n + 1),
    refresh,
  };
}
