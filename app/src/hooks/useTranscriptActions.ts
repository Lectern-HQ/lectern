import { useState } from "react";

import { exportTranscript, showTranscript, type ExportFormat } from "../api/tauri";
import { sentence } from "../job/messages";

/** What the transcript view can do with the transcript, and the line saying how it went. */
export interface TranscriptActions {
  /** The last action's result, for the status line. */
  status?: string;
  /** Copies `text` (the `.txt` as Rust sent it). */
  copy: (text: string) => void;
  /** Has Rust export transcript `id` (the last job's when null) as `format`. */
  exportAs: (format: ExportFormat, id: number | null) => void;
  /** Has Rust show transcript `id` (the last job's when null) in the Finder. */
  show: (id: number | null) => void;
}

/** Copy, export and Show in Finder; export and Finder are done by Rust. */
export function useTranscriptActions(): TranscriptActions {
  const [status, setStatus] = useState<string>();
  const failed = (reason: unknown) => setStatus(sentence(String(reason)));
  return {
    status,
    copy: (text) =>
      void navigator.clipboard.writeText(text).then(
        () => setStatus("Copied the whole transcript."),
        () => setStatus("The transcript could not be copied."),
      ),
    exportAs: (format, id) =>
      void exportTranscript(format, id).then((place) => setStatus(place ? `Exported to ${place}.` : undefined), failed),
    show: (id) => void showTranscript(id).catch(failed),
  };
}
