import type { Transcript } from "../api/tauri";
import { languageName } from "../job/languages";
import { formatDay, formatDuration } from "../job/units";
import { Icon } from "./Icons";

/** The transcript page's top: the lecture's title, and its language, day, length and skipped
 *  break. */
export function TranscriptHeader({ transcript }: { transcript: Transcript }) {
  const skipped = transcript.passages.find((p) => p.kind === "break");
  return (
    <header className="transcript-head">
      <h1 className="page-title">{transcript.title}</h1>
      <div className="chips">
        <span className="chip">{languageName(transcript.language)}</span>
        <span className="chip">
          <Icon name="calendar" small />
          {formatDay(transcript.date)}
        </span>
        <span className="chip">
          <Icon name="clock" small />
          {formatDuration(transcript.duration)}
        </span>
        {skipped?.kind === "break" && <span className="chip">{skipped.label}</span>}
      </div>
    </header>
  );
}
