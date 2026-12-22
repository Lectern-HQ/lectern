import type { Transcript } from "../api/tauri";
import { SUBTITLE_EXTENSIONS } from "../job/exports";
import { Notice } from "./Notice";

/** A full stop at the end of a warning, left out so the sentence ends with one only. */
const TRAILING_STOP = /\.$/;

/** Where the finished transcript was saved, and the recording if it was kept. */
export function SavedNotice({ transcript }: { transcript: Transcript }) {
  return (
    <Notice title={transcript.title}>
      Saved as {transcript.fileName} and as subtitles ({SUBTITLE_EXTENSIONS}) in {transcript.folder}.
      {transcript.media && ` The recording is kept as ${transcript.media}.`}
      {transcript.historyError && ` Your lectures may not list it after you change the output folder: ${transcript.historyError}.`}
      {transcript.warnings.map((warning) => ` ${warning.replace(TRAILING_STOP, "")}.`).join("")}
    </Notice>
  );
}
