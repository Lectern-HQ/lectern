import { useState } from "react";

import { deleteHistory, historyRows, openHistory, type ExportFormat, type HistoryRow, type Transcript } from "../api/tauri";
import { sentence } from "../job/messages";
import { useSaved } from "./useSaved";
import { useTranscriptActions } from "./useTranscriptActions";

/** History as Rust keeps it, and what the user can do with a row. */
export interface History {
  /** The transcripts made before, newest first; `undefined` while loading, `null` if History could not be read. */
  rows: HistoryRow[] | null | undefined;
  /** The transcript opened for reading, if any. */
  reading?: Transcript;
  /** The last action's result, for the status line. */
  status?: string;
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
}

/** History from Rust. Rows are named by id: Copy reads the transcript from Rust, Export
 *  has Rust export that transcript's own file. */
export function useHistory(): History {
  const { value, save } = useSaved("history", historyRows);
  const [reading, setReading] = useState<Transcript>();
  const [problem, setProblem] = useState<string>();
  const actions = useTranscriptActions();
  const failed = (reason: unknown) => setProblem(sentence(String(reason)));
  /** Opens `id` in Rust, then does `then` with it. */
  const withOpened = (id: number, then: (transcript: Transcript) => void) => {
    setProblem(undefined);
    openHistory(id).then(then, failed);
  };
  return {
    rows: value,
    reading,
    status: problem ?? actions.status,
    open: (id) => withOpened(id, setReading),
    close: () => setReading(undefined),
    copy: (id) => withOpened(id, (transcript) => actions.copy(transcript.text)),
    exportAs: (id, format) => {
      setProblem(undefined);
      actions.exportAs(format, id);
    },
    remove: (id) => {
      setProblem(undefined);
      void save(deleteHistory(id)).then((reason) => reason && failed(reason));
    },
  };
}
