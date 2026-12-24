import type { Transcript } from "../api/tauri";
import { languageName } from "../job/languages";
import { showInFolderLabel } from "../job/platform";
import { formatDay, formatDuration } from "../job/units";

/** Props of {@link TranscriptHeader}. */
interface Props {
  /** The transcript shown. */
  transcript: Transcript;
  /** Shows its file in the Finder, or Explorer on Windows. */
  onShow: () => void;
}

/** The transcript page's top: the lecture's title, its language, day and length, and the way
 *  to its file. */
export function TranscriptHeader({ transcript, onShow }: Props) {
  const { title, language, date, duration } = transcript;
  return (
    <div>
      <h1 className="page-title">{title}</h1>
      <p className="transcript-about">
        {languageName(language)}, {formatDay(date)}, {formatDuration(duration)}.{" "}
        <button className="lnk" type="button" onClick={onShow}>
          {showInFolderLabel()}
        </button>
      </p>
    </div>
  );
}
