import type { Transcript } from "../api/tauri";
import { LANGUAGES } from "../job/languages";
import { formatDay, formatDuration } from "../job/units";
import { Icon } from "./Icons";

/** The transcript view's top: Back, the lecture's title, and its day, language and length. */
export function TranscriptHeader({ transcript, onBack }: { transcript: Transcript; onBack: () => void }) {
  const language = LANGUAGES.find((l) => l.code === transcript.language)?.label ?? transcript.language;
  return (
    <header className="transcript-head">
      <button className="btn btn-quiet btn-sm transcript-back" type="button" onClick={onBack}>
        Back
      </button>
      <h1 className="t-title serif transcript-title">{transcript.title}</h1>
      <div className="chips">
        <span className="chip">
          <Icon name="calendar" small />
          {formatDay(transcript.date)}
        </span>
        <span className="chip">{language}</span>
        <span className="chip">
          <Icon name="clock" small />
          {formatDuration(transcript.duration)}
        </span>
      </div>
    </header>
  );
}
