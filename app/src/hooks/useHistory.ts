import { useState } from "react";

import { deleteHistory, historyRows, type ExportFormat, type HistoryRow, type Transcript } from "../api/tauri";
import { usePastTranscript } from "./usePastTranscript";
import { useSaved } from "./useSaved";
import type { Notice } from "../components/Toast";
import { useTranscriptActions } from "./useTranscriptActions";

/** History as Rust keeps it, and what the user can do with a row. */
export interface History {
  /** The transcripts made before, newest first; `undefined` while loading, `null` if History could not be read. */
  rows: HistoryRow[] | null | undefined;
  /** The transcript opened for reading, if any. */
  reading?: Transcript;
  /** Why reading, opening or deleting failed, for the status line. */
  problem?: string;
  /** How the last copy or export went, for the toast. */
  notice?: Notice;
  /** Opens a transcript for reading. */
  open: (id: number) => void;
  /** Goes back from the transcript to the list. */
  close: () => void;
  /** Copies a transcript's text. */
  copy: (id: number) => void;
  /** Has Rust export a transcript as `format`. */
  exportAs: (id: number, format: ExportFormat) => void;
  /** Has Rust delete a transcript's files; the list shows what Rust says is left. */
  remove: (id: number) => void;
  /** Reads the list from Rust again, after it could not be read. */
  reload: () => void;
}

/** History from Rust. Rows are named by id: Copy reads the transcript from Rust, Export
 *  has Rust export that transcript's own file. */
export function useHistory(): History {
  const { value, save } = useSaved("history", historyRows);
  const [reading, setReading] = useState<Transcript>();
  const past = usePastTranscript();
  const actions = useTranscriptActions();
  /** Shows the list Rust sends back, or why it could not. */
  const show = (rows: Promise<HistoryRow[]>) => {
    past.clear();
    void save(rows).then((reason) => reason && past.report(reason));
  };
  return {
    rows: value,
    reading,
    problem: past.problem,
    notice: actions.notice,
    open: (id) => past.open(id, setReading),
    close: () => setReading(undefined),
    copy: (id) => past.open(id, (transcript) => actions.copy(transcript.text)),
    exportAs: (id, format) => {
      past.clear();
      actions.exportAs(format, id);
    },
    remove: (id) => show(deleteHistory(id)),
    reload: () => show(historyRows()),
  };
}
