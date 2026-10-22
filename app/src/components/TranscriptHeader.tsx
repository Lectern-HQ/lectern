import type { Transcript } from "../api/tauri";
import { languageName } from "../job/languages";
import { formatDay, formatDuration } from "../job/units";
import { Icon } from "./Icons";

/** Props of {@link TranscriptHeader}. */
interface Props {
  /** The transcript shown. */
  transcript: Transcript;
  /** Whether it was just made, so the top says it is ready and leads to another lecture. */
  ready?: boolean;
  /** The link back, for example "Back to History", when it was opened from a list. */
  backLabel: string;
  /** Leaves the transcript: back to the list, or to the start for another lecture. */
  onBack: () => void;
}

/** The transcript view's top: that it is ready or the way back, the lecture's title, and its
 *  language, day, length and skipped break. */
export function TranscriptHeader({ transcript, ready = false, backLabel, onBack }: Props) {
  const skipped = transcript.passages.find((p) => p.kind === "break");
  return (
    <header className="transcript-head">
      {ready ? (
        <div className="transcript-ready">
          <Icon name="check" small />
          <span className="t-small strong">Your transcript is ready</span>
        </div>
      ) : (
        <button className="lnk back" type="button" onClick={onBack}>
          <Icon name="back" small />
          {backLabel}
        </button>
      )}
      <div className="between transcript-title-row">
        <h1 className="t-title serif transcript-title">{transcript.title}</h1>
        {ready && (
          <button className="btn btn-quiet btn-sm" type="button" onClick={onBack}>
            Transcribe another lecture
          </button>
        )}
      </div>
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
