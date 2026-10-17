import { historyRows, type Transcript } from "../api/tauri";
import { useLoaded } from "../hooks/useLoaded";
import { usePastTranscript } from "../hooks/usePastTranscript";
import { languageName } from "../job/languages";
import { formatDay, formatDuration } from "../job/units";
import { StatusLine } from "./StatusLine";

/** How many of the latest transcripts the main screen lists. */
const RECENT_COUNT = 3;

/** Props of {@link RecentList}. */
interface Props {
  /** Called with a transcript Rust read back, to show it. */
  onRead: (transcript: Transcript) => void;
  /** Goes to the History screen. */
  onSeeAll: () => void;
  /** The chosen browser's name, for the first visit's hint. */
  browser?: string;
}

/** The main screen's Recent list: the latest transcripts, each opening its transcript, and
 *  See all. Loaded from Rust each time the screen is shown; on a first visit, how to start. */
export function RecentList({ onRead, onSeeAll, browser }: Props) {
  const rows = useLoaded("recent", historyRows);
  const past = usePastTranscript();
  if (rows?.length === 0) return <FirstVisit browser={browser} />;
  if (!rows) return null;
  return (
    <section className="recent" aria-labelledby="recent-title">
      <div className="between">
        <h2 className="t-small strong recent-title" id="recent-title">
          Recent
        </h2>
        <button className="lnk t-small" type="button" onClick={onSeeAll}>
          See all
        </button>
      </div>
      <ul className="rows">
        {rows.slice(0, RECENT_COUNT).map((row) => (
          <li className="row" key={row.id}>
            <button className="recent-row" type="button" onClick={() => past.open(row.id, onRead)}>
              <span className="recent-name">{row.title}</span>
              <span className="t-cap">
                {formatDay(row.date)}, {languageName(row.language)}, {formatDuration(row.duration)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <StatusLine text={past.problem} />
    </section>
  );
}

/** The design's first visit: no transcript yet, and where the link comes from. */
function FirstVisit({ browser = "your browser" }: { browser?: string }) {
  return (
    <div className="first-visit">
      <p className="strong">No transcripts yet</p>
      <p className="text2">Open the lecture in {browser}, copy its address from the top bar, and paste it above.</p>
    </div>
  );
}
