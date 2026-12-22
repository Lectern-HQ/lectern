import { useEffect, useState } from "react";

import { exportTranscript, showTranscript, type ExportFormat } from "../api/tauri";
import { TOAST_MS, type ToastNote } from "../components/Toast";
import { sentence } from "../job/messages";

/** What the transcript view can do with the transcript, and the toast saying how it went. */
export interface TranscriptActions {
  /** The last action's result, for the toast. */
  notice?: ToastNote;
  /** Copies `text` (the `.txt` as Rust sent it). */
  copy: (text: string) => void;
  /** Has Rust export transcript `id` as `format`. */
  exportAs: (format: ExportFormat, id: number) => void;
  /** Has Rust show transcript `id` in the Finder, or Explorer on Windows. */
  show: (id: number) => void;
}

/** Copy, export and Show in Finder; export and Finder are done by Rust. Each result's notice
 *  is cleared after {@link TOAST_MS}, so it is not shown again when its screen comes back. */
export function useTranscriptActions(): TranscriptActions {
  const [notice, setNotice] = useState<ToastNote>();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(undefined), TOAST_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  const done = (text: string) => setNotice({ text, ok: true });
  const failed = (reason: unknown) => setNotice({ text: sentence(reason), ok: false });
  return {
    notice,
    copy: (text) =>
      void navigator.clipboard.writeText(text).then(
        () => done("Copied the whole transcript."),
        () => failed("The transcript could not be copied."),
      ),
    exportAs: (format, id) =>
      void exportTranscript(format, id).then((place) => (place ? done(`Exported to ${place}.`) : setNotice(undefined)), failed),
    show: (id) => void showTranscript(id).catch(failed),
  };
}
