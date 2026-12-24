import { useEffect, useState } from "react";

import { exportTranscript, showTranscript, type ExportFormat } from "../api/tauri";
import { sentence, type ToastNote } from "../job/messages";

/** How long a toast stays on screen, in milliseconds. */
const TOAST_MS = 4000;

/** The note once the text is copied. */
const COPIED = "Copied the whole transcript.";

/** What the transcript view can do with the transcript, and the toast saying how it went. */
export interface TranscriptActions {
  /** The last action's result, for the toast. */
  notice?: ToastNote;
  /** Whether that action was a copy that worked, for a button that says so itself. */
  copied: boolean;
  /** Copies `text` (the `.txt` as Rust sent it). */
  copy: (text: string) => void;
  /** Has Rust save a copy of transcript `id` as `format`, where the user says. */
  exportAs: (format: ExportFormat, id: number) => void;
  /** Has Rust show transcript `id` in the Finder, or Explorer on Windows. */
  show: (id: number) => void;
}

/** Where a copy went, from the home folder: `~/Downloads/a.srt` reads `Downloads/a.srt`. */
const fromHome = (place: string) => place.replace(/^~\//, "");

/** Copy, Save a copy and Show in Finder; the last two are done by Rust. Each result's notice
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
    copied: notice?.text === COPIED,
    copy: (text) =>
      void navigator.clipboard.writeText(text).then(
        () => done(COPIED),
        () => failed("The transcript could not be copied."),
      ),
    exportAs: (format, id) =>
      void exportTranscript(format, id).then(
        (place) => (place ? done(`Copy saved to ${fromHome(place)}`) : setNotice(undefined)),
        failed,
      ),
    show: (id) => void showTranscript(id).catch(failed),
  };
}
