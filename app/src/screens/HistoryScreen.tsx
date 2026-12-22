import { useState } from "react";

import type { HistoryRow } from "../api/tauri";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { HistoryList } from "../components/HistoryList";
import { Loading } from "../components/Loading";
import { Notice } from "../components/Notice";
import { StatusLine } from "../components/StatusLine";
import { TextField } from "../components/TextField";
import { Toast } from "../components/Toast";
import type { History } from "../hooks/useHistory";
import { matches } from "../job/search";

/** Props of {@link HistoryScreen}. */
interface Props {
  /** History from Rust and its actions. */
  history: History;
}

/** How many rows stand in for the list while it loads. */
const PLACEHOLDER_ROWS = 5;

/** The History screen: past transcripts to search, open, copy, export and delete. Deleting
 *  asks first. */
export function HistoryScreen({ history }: Props) {
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<HistoryRow>();
  const { rows, problem, notice } = history;
  return (
    <section className="history">
      <div className="between history-head">
        <h1 className="page-title">History</h1>
        {rows !== null && rows?.length !== 0 && (
          <TextField
            size="search"
            className="history-search"
            aria-label="Search transcripts"
            placeholder="Search transcripts"
            value={query}
            onChange={setQuery}
          />
        )}
      </div>
      <StatusLine text={problem} />
      <HistoryBody history={history} query={query} onDelete={setDeleting} />
      {deleting && (
        <Dialog
          title="Delete this transcript?"
          actions={[
            { label: "Cancel", onClick: () => setDeleting(undefined) },
            {
              label: "Delete",
              tone: "danger",
              onClick: () => {
                history.remove(deleting.id);
                setDeleting(undefined);
              },
            },
          ]}
          onClose={() => setDeleting(undefined)}
        >
          {`The text and subtitle files of “${deleting.title}” are deleted from this computer. A kept recording stays.`}
        </Dialog>
      )}
      <Toast note={notice} />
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
      <Loading>Loading your transcripts…</Loading>
    </div>
  );
}

/** Why the list is missing, with a way to read it again. */
function HistoryUnreadable({ onRetry }: { onRetry: () => void }) {
  const retry = (
    <Button tone="primary" onClick={onRetry}>
      Retry
    </Button>
  );
  return (
    <Notice title="History could not be read" actions={retry} alert>
      Lectern could not read the list of your transcripts. Check that the output folder still exists, then try again.
    </Notice>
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
