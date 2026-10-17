import { useState } from "react";

import { historyRows, openHistory, type Transcript } from "../api/tauri";
import { useLoaded } from "../hooks/useLoaded";
import { languageName } from "../job/languages";
import { sentence } from "../job/messages";
import { formatDay, formatDuration } from "../job/units";

/** How many of the latest transcripts the main screen lists. */
const RECENT_COUNT = 3;

/** Props of {@link RecentList}. */
interface Props {
  /** Called with a transcript Rust read back, to show it. */
  onRead: (transcript: Transcript) => void;
  /** Goes to the History screen. */
  onSeeAll: () => void;
}

/** The main screen's Recent list: the latest transcripts, each opening its transcript, and
 *  See all. Loaded from Rust each time the screen is shown; nothing while History is empty. */
export function RecentList({ onRead, onSeeAll }: Props) {
  const rows = useLoaded("recent", historyRows);
  const [problem, setProblem] = useState<string>();
  if (!rows?.length) return null;
  const open = (id: number) => openHistory(id).then(onRead, (reason: unknown) => setProblem(sentence(String(reason))));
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
            <button className="recent-row" type="button" onClick={() => void open(row.id)}>
              <span className="recent-name">{row.title}</span>
              <span className="t-cap">
                {formatDay(row.date)}, {languageName(row.language)}, {formatDuration(row.duration)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {problem && (
        <p className="t-cap transcript-status" role="status">
          {problem}
        </p>
      )}
    </section>
  );
}
