import type { ExportFormat, HistoryRow } from "../api/tauri";
import { formatDay, formatDuration } from "../job/units";
import { ExportMenu } from "./ExportMenu";
import { Icon } from "./Icons";

/** Props of {@link HistoryList}. */
interface Props {
  /** The rows to show, newest first. */
  rows: HistoryRow[];
  /** Opens a transcript. */
  onOpen: (id: number) => void;
  /** Copies a transcript's text. */
  onCopy: (id: number) => void;
  /** Exports a transcript as `format`. */
  onExport: (id: number, format: ExportFormat) => void;
  /** Asks to delete a transcript. */
  onDelete: (row: HistoryRow) => void;
}

/** The past transcripts in the canvas's columns: title, date, language, length, actions. */
export function HistoryList({ rows, onOpen, onCopy, onExport, onDelete }: Props) {
  return (
    <div>
      <div className="history-grid history-columns t-cap strong" aria-hidden="true">
        <span>Title</span>
        <span>Date</span>
        <span>Language</span>
        <span>Duration</span>
        <span />
      </div>
      <ul className="rows history-rows" aria-label="Past transcripts">
        {rows.map((row) => (
          <li className="row history-grid" key={row.id}>
            <button className="row-title" type="button" onClick={() => onOpen(row.id)}>
              {row.title}
            </button>
            <span className="t-small text2">{formatDay(row.date)}</span>
            <span>
              <span className="chip">{row.language.toUpperCase()}</span>
            </span>
            <span className="t-small text2 mono">{formatDuration(row.duration)}</span>
            <span className="history-actions">
              <button className="ib" type="button" aria-label={`Open ${row.title}`} onClick={() => onOpen(row.id)}>
                <Icon name="open" small />
              </button>
              <button className="ib" type="button" aria-label={`Copy ${row.title}`} onClick={() => onCopy(row.id)}>
                <Icon name="copy" small />
              </button>
              <ExportMenu iconLabel={`Export ${row.title}`} onExport={(format) => onExport(row.id, format)} />
              <button className="ib" type="button" aria-label={`Delete ${row.title}`} onClick={() => onDelete(row)}>
                <Icon name="trash" small />
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
