import type { Transcript } from "../api/tauri";
import { SUBTITLE_EXTENSIONS } from "../job/exports";
import { Banner } from "./Banner";

/** A full stop at the end of a warning, left out so the sentence ends with one only. */
const TRAILING_STOP = /\.$/;

/** Where the finished transcript was saved, and the recording if it was kept. */
export function SavedBanner({ transcript }: { transcript: Transcript }) {
  return (
    <Banner tone="info" icon="check" title={transcript.title}>
      Saved as {transcript.fileName} and as subtitles ({SUBTITLE_EXTENSIONS}) in {transcript.folder}.
      {transcript.media && ` The recording is kept as ${transcript.media}.`}
      {transcript.historyError && ` History may not find it after you change the output folder: ${transcript.historyError}.`}
      {transcript.warnings.map((warning) => ` ${warning.replace(TRAILING_STOP, "")}.`).join("")}
    </Banner>
  );
}
