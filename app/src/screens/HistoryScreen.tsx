import { useState } from "react";

import type { HistoryRow } from "../api/tauri";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { HistoryList } from "../components/HistoryList";
import { Icon } from "../components/Icons";
import type { History } from "../hooks/useHistory";
import { matches } from "../job/search";
import { TranscriptScreen } from "./TranscriptScreen";

/** Props of {@link HistoryScreen}. */
interface Props {
  /** History from Rust and its actions. */
  history: History;
  /** Goes to the Transcribe screen. */
  onTranscribe: () => void;
}

/** The History screen: past transcripts to search, open, copy, export and delete, or the
 *  open transcript. Deleting asks first. */
export function HistoryScreen({ history, onTranscribe }: Props) {
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<HistoryRow>();
  const { rows, reading, status } = history;
  if (reading) return <TranscriptScreen transcript={reading} onBack={history.close} />;
  const shown = rows?.filter((row) => matches(row.title, query)) ?? [];
  return (
    <section className="history screen-col">
      <div className="between history-head">
        <h1 className="t-title">History</h1>
        {rows && rows.length > 0 && (
          <label className="field history-search">
            <Icon name="search" small />
            <input
              className="bare"
              type="search"
              placeholder="Search transcripts"
              aria-label="Search transcripts"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        )}
      </div>
      {status && (
        <p className="t-cap transcript-status" role="status">
          {status}
        </p>
      )}
      {rows === null && <p className="text2">History could not be read.</p>}
      {rows?.length === 0 && <EmptyHistory onTranscribe={onTranscribe} />}
      {rows && rows.length > 0 && (
        <HistoryList
          rows={shown}
          onOpen={history.open}
          onCopy={history.copy}
          onExport={history.exportAs}
          onDelete={setDeleting}
        />
      )}
      {rows && rows.length > 0 && shown.length === 0 && <p className="text2">No transcript matches.</p>}
      {deleting && (
        <ConfirmDialog
          title="Delete this transcript?"
          body={`The text and subtitle files of “${deleting.title}” are deleted from this computer. A kept recording stays.`}
          confirmLabel="Delete"
          keepLabel="Keep"
          onConfirm={() => {
            history.remove(deleting.id);
            setDeleting(undefined);
          }}
          onKeep={() => setDeleting(undefined)}
        />
      )}
    </section>
  );
}

/** The canvas's empty History: what will appear, and a way to make the first transcript. */
function EmptyHistory({ onTranscribe }: { onTranscribe: () => void }) {
  return (
    <div className="history-empty">
      <span className="empty-icon">
        <Icon name="clock" />
      </span>
      <h2 className="t-title">No transcripts yet</h2>
      <p className="text2">Your transcripts will appear here. They are saved on this computer only.</p>
      <button className="btn btn-primary" type="button" onClick={onTranscribe}>
        Transcribe a lecture
      </button>
    </div>
  );
}
