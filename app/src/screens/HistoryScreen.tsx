import { useState } from "react";

import type { HistoryRow } from "../api/tauri";
import { Banner } from "../components/Banner";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { HistoryList } from "../components/HistoryList";
import { SearchBox } from "../components/SearchBox";
import { StatusLine } from "../components/StatusLine";
import { Toast } from "../components/Toast";
import type { History } from "../hooks/useHistory";
import { matches } from "../job/search";
import { TranscriptScreen } from "./TranscriptScreen";

/** Props of {@link HistoryScreen}. */
interface Props {
  /** History from Rust and its actions. */
  history: History;
}

/** How many rows stand in for the list while it loads. */
const PLACEHOLDER_ROWS = 5;

/** The History screen: past transcripts to search, open, copy, export and delete, or the
 *  open transcript. Deleting asks first. */
export function HistoryScreen({ history }: Props) {
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<HistoryRow>();
  const { rows, reading, problem, notice } = history;
  if (reading) return <TranscriptScreen transcript={reading} backLabel="Back to History" onBack={history.close} />;
  return (
    <section className="history screen-col">
      <div className="between history-head">
        <h1 className="t-title">History</h1>
        {rows !== null && rows?.length !== 0 && (
          <SearchBox label="Search transcripts" className="history-search" query={query} onQuery={setQuery} />
        )}
      </div>
      <StatusLine text={problem} />
      <HistoryBody history={history} query={query} onDelete={setDeleting} />
      {deleting && (
        <ConfirmDialog
          title="Delete this transcript?"
          body={`The text and subtitle files of “${deleting.title}” are deleted from this computer. A kept recording stays.`}
          confirmLabel="Delete"
          keepLabel="Cancel"
          onConfirm={() => {
            history.remove(deleting.id);
            setDeleting(undefined);
          }}
          onKeep={() => setDeleting(undefined)}
        />
      )}
      <Toast notice={notice} />
    </section>
  );
}

/** Props of {@link HistoryBody}. */
interface BodyProps {
  /** History from Rust and its actions. */
  history: History;
  /** What the user typed in the search box. */
  query: string;
  /** Asks to delete a transcript. */
  onDelete: (row: HistoryRow) => void;
}

/** Under the title: the list while it loads, why it could not be read, that there is
 *  nothing yet or nothing matching, or the rows that match. */
function HistoryBody({ history, query, onDelete }: BodyProps) {
  const { rows } = history;
  if (rows === undefined) return <HistoryLoading />;
  if (rows === null) return <HistoryUnreadable onRetry={history.reload} />;
  if (rows.length === 0) return <EmptyHistory />;
  const shown = rows.filter((row) => matches(row.title, query));
  if (shown.length === 0) return <p className="t-small text2 history-note">No transcript matches.</p>;
  return (
    <HistoryList
      rows={shown}
      onOpen={history.open}
      onCopy={history.copy}
      onExport={history.exportAs}
      onDelete={onDelete}
    />
  );
}

/** Grey rows where the transcripts will be, and a line saying they are being read. */
function HistoryLoading() {
  return (
    <div className="history-loading">
      {Array.from({ length: PLACEHOLDER_ROWS }, (_, i) => (
        <div className="history-grid history-placeholder" key={i} aria-hidden="true">
          <span className="skel skel-title" />
          <span className="skel skel-short" />
          <span className="skel skel-date" />
          <span className="skel skel-short" />
          <span />
        </div>
      ))}
      <div className="quiet-line">
        <span className="spin spin-sm" />
        <span>Loading your transcripts…</span>
      </div>
    </div>
  );
}

/** Why the list is missing, with a way to read it again. */
function HistoryUnreadable({ onRetry }: { onRetry: () => void }) {
  return (
    <Banner tone="warn" icon="warning" title="History could not be read">
      Lectern could not read the list of your transcripts. Check that the output folder still exists, then try again.
      <div className="banner-actions">
        <button className="btn btn-sm btn-primary" type="button" onClick={onRetry}>
          Retry
        </button>
      </div>
    </Banner>
  );
}

/** The design's empty History: what will appear here. */
function EmptyHistory() {
  return (
    <div className="history-empty">
      <div className="strong">No transcripts yet</div>
      <div className="t-small text2">Your finished transcripts will appear here.</div>
    </div>
  );
}
