import type { ExportFormat, HistoryRow } from "../api/tauri";
import { languageName } from "../job/languages";
import { formatDay, formatDuration } from "../job/units";
import { ExportMenu } from "./ExportMenu";
import { IconButton } from "./IconButton";
import type { IconName } from "./Icons";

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

/** The past transcripts in the design's columns: title, language, date, length, actions. */
export function HistoryList({ rows, onOpen, onCopy, onExport, onDelete }: Props) {
  return (
    <div>
      <div className="history-grid history-columns t-cap" aria-hidden="true">
        <span>Title</span>
        <span>Language</span>
        <span>Date</span>
        <span>Duration</span>
        <span />
      </div>
      <ul className="rows" aria-label="Past transcripts">
        {rows.map((row) => (
          <li className="row history-grid" key={row.id}>
            <button className="row-title" type="button" onClick={() => onOpen(row.id)}>
              {row.title}
            </button>
            <span className="t-small text2">{languageName(row.language)}</span>
            <span className="t-small text2">{formatDay(row.date)}</span>
            <span className="t-small text2">{formatDuration(row.duration)}</span>
            <span className="history-actions">
              <RowAction verb="Open" icon="open" row={row} onClick={() => onOpen(row.id)} />
              <RowAction verb="Copy" icon="copy" row={row} onClick={() => onCopy(row.id)} />
              <ExportMenu
                button={(props) => (
                  <IconButton {...props} icon="download" label={`Export ${row.title}`} title="Download" small />
                )}
                onExport={(format) => onExport(row.id, format)}
              />
              <RowAction verb="Delete" icon="trash" row={row} onClick={() => onDelete(row)} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Props of {@link RowAction}. */
interface RowActionProps {
  /** What it does, in one word: its tooltip, and with the row's title its accessible name. */
  verb: string;
  /** Its icon. */
  icon: IconName;
  /** The row it acts on. */
  row: HistoryRow;
  /** Does it. */
  onClick: () => void;
}

/** An icon button of a row, named `Open Macroeconomics II` for screen readers and with
 *  `Open` as its tooltip. */
function RowAction({ verb, icon, row, onClick }: RowActionProps) {
  return <IconButton icon={icon} label={`${verb} ${row.title}`} title={verb} small onClick={onClick} />;
}
