import type { HistoryRow, Transcript } from "../api/tauri";
import { usePastTranscript } from "../hooks/usePastTranscript";
import { languageName } from "../job/languages";
import { formatDay, formatDuration } from "../job/units";
import { Icon } from "./Icons";
import { StatusLine } from "./StatusLine";

/** How many of the latest transcripts the main screen lists. */
const RECENT_COUNT = 3;

/** Props of {@link RecentList}. */
interface Props {
  /** Every transcript, newest first, as Rust listed them; null when they could not be read. */
  rows: HistoryRow[] | null | undefined;
  /** Called with a transcript Rust read back, to show it. */
  onRead: (transcript: Transcript) => void;
  /** Goes to the History screen. */
  onSeeAll: () => void;
}

/** The main screen's Recent list: the latest transcripts, each opening its transcript, and
 *  See all. Before the first transcript, a line saying they will appear here. */
export function RecentList({ rows, onRead, onSeeAll }: Props) {
  const past = usePastTranscript();
  if (!rows) return null;
  if (rows.length === 0) {
    return (
      <section className="recent" aria-labelledby="recent-title">
        <h2 className="t-small strong recent-title" id="recent-title">
          Recent
        </h2>
        <p className="t-small text2 recent-empty">
          Your transcripts will appear here. They are saved on this computer only.
        </p>
      </section>
    );
  }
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
              <span className="recent-text">
                <span className="recent-name">{row.title}</span>
                <span className="t-cap">
                  {languageName(row.language)}, {formatDay(row.date)}, {formatDuration(row.duration)}
                </span>
              </span>
              <Icon name="next" small />
            </button>
          </li>
        ))}
      </ul>
      <StatusLine text={past.problem} />
    </section>
  );
}
