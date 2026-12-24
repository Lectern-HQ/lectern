import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";

import type { HistoryRow } from "../api/tauri";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { IconButton } from "../components/IconButton";
import { LectureList } from "../components/LectureList";
import { Loading } from "../components/Loading";
import type { MenuItem } from "../components/Menu";
import { TextField } from "../components/TextField";
import { Toast } from "../components/Toast";
import type { AppState } from "../hooks/useApp";
import type { Draft } from "../hooks/useDraft";
import { useFocusWhenRowGoes } from "../hooks/useFocusWhenRowGoes";
import { useHistory, type History } from "../hooks/useHistory";
import { placeOf, useReturnTo, type ListPlace } from "../hooks/useListPlace";
import { EXPORTS } from "../job/exports";
import { LONG_LIST, unreadWords } from "../job/lectures";
import { APP_NAME } from "../job/messages";
import { showInFolderLabel } from "../job/platform";
import { isAll, newTranscripts } from "../job/queue";
import { matches } from "../job/search";
import { shownFolder } from "../job/units";

/** Props of {@link LecturesArea}. */
interface Props {
  /** The app's state. */
  app: AppState;
  /** Shown instead of the list while there are no lectures, and no folder that may hold some. */
  empty?: ReactNode;
}

/** The user's lectures on the home page, read from Rust each time it shows: under the link
 *  form, or under anything else the page is about. */
export function LecturesArea({ app, empty }: Props) {
  const { views, lectures, draft, settings } = app;
  const { queue } = lectures;
  const history = useHistory(
    (transcript) => views.openTranscript(transcript, placeOf(transcript.historyId)),
    (id) => isAll(queue, id) && lectures.clear(),
  );
  const { rows, unread, refresh } = history;
  const focus = useFocusWhenRowGoes<HTMLDivElement & HTMLHeadingElement>(rows?.length ?? 0);
  // Read when the page opened; a lecture done since is not in it yet.
  const made = useRef(queue.done.length);
  useEffect(() => {
    if (queue.done.length > made.current) refresh();
    made.current = queue.done.length;
  }, [queue.done.length, refresh]);
  if (rows === undefined) return <LecturesLoading />;
  const reasons = rows === null ? [unreadableWords(settings.general?.outputFolder)] : unread.map(unreadWords);
  const missing = reasons.length > 0 && <Unreadable reasons={reasons} onRetry={history.reload} />;
  if (rows === null || (rows.length === 0 && missing)) {
    return (
      <section className="lectures">
        <h2 ref={focus} tabIndex={-1}>
          Your lectures
        </h2>
        {missing}
      </section>
    );
  }
  return (
    <>
      {rows.length === 0 ? (
        <div className="lectures-empty" ref={focus} tabIndex={-1}>
          {empty}
        </div>
      ) : (
        <Lectures rows={rows} fresh={newTranscripts(queue)} history={history} draft={draft} place={views.place} heading={focus}>
          {missing}
        </Lectures>
      )}
      <Toast note={history.notice} />
    </>
  );
}

/** Props of {@link Lectures}. */
interface LecturesProps {
  /** The lectures, at least one, newest first. */
  rows: HistoryRow[];
  /** The ids of those the list of lectures has just made. */
  fresh: ReadonlySet<number>;
  /** What the user can do with one. */
  history: History;
  /** Holds the search. */
  draft: Draft;
  /** Where the user left the list to read a lecture. */
  place?: ListPlace;
  /** Takes the focus when a line goes. */
  heading: Ref<HTMLHeadingElement>;
  /** Shown above them: why some are missing. */
  children?: ReactNode;
}

/** The lectures with their search. Deleting one asks first, then the focus goes to the
 *  heading, as the line it was on is gone. */
function Lectures({ rows, fresh, history, draft, place, heading, children }: LecturesProps) {
  useReturnTo(place);
  const [deleting, setDeleting] = useState<HistoryRow>();
  const { query = "" } = draft;
  const shown = rows.filter((row) => matches(row.title, query));
  const long = rows.length >= LONG_LIST;
  return (
    <section className={long ? "lectures lectures-long" : "lectures"} aria-labelledby="lectures-title">
      <div className="lectures-head">
        <h2 id="lectures-title" ref={heading} tabIndex={-1}>
          Your lectures{long && <span className="lectures-count"> {rows.length}</span>}
        </h2>
        <LectureSearch query={draft.query} onChange={draft.setQuery} />
      </div>
      {children}
      {history.problem && (
        <p className="problem lectures-problem" role="alert">
          {history.problem}
        </p>
      )}
      <LectureList
        rows={shown}
        fresh={fresh}
        months={long && !query.trim()}
        onOpen={history.open}
        menuOf={(row) => menuOf(row, history, setDeleting)}
      />
      <p className="lectures-none" role="status">
        {shown.length === 0 && `No lecture is called “${query.trim()}”. This searches titles, not the text inside.`}
      </p>
      {deleting && <DeleteQuestion row={deleting} onDelete={history.remove} onClose={() => setDeleting(undefined)} />}
    </section>
  );
}

/** The lines of `row`'s menu; `onDelete` asks before deleting. */
function menuOf(row: HistoryRow, history: History, onDelete: (row: HistoryRow) => void): MenuItem[] {
  const { id } = row;
  return [
    { label: "Open", onSelect: () => history.open(id) },
    { label: "Copy text", onSelect: () => history.copy(id) },
    ...EXPORTS.map(({ format, name }) => ({
      label: `Save a copy as ${name.toLowerCase().replace("plain ", "")}`,
      onSelect: () => history.exportAs(id, format),
    })),
    { label: showInFolderLabel(), onSelect: () => history.show(id) },
    { label: "Delete", danger: true, onSelect: () => onDelete(row) },
  ];
}

/** Props of {@link LectureSearch}. */
interface SearchProps {
  /** What is searched; undefined while the search is closed. */
  query: string | undefined;
  /** Changes the search, or closes it with undefined. */
  onChange: (query: string | undefined) => void;
}

/** The magnifier, and the field it opens. Escape or the cross closes the field, and the focus
 *  goes back to the magnifier. */
function LectureSearch({ query, onChange }: SearchProps) {
  const [used, setUsed] = useState(false);
  const show = (next: string | undefined) => {
    setUsed(true);
    onChange(next);
  };
  if (query === undefined) {
    return <IconButton icon="search" label="Search your lectures" autoFocus={used} onClick={() => show("")} />;
  }
  return (
    <TextField
      size="search"
      className="lectures-search"
      aria-label="Search your lectures"
      autoFocus={used}
      value={query}
      onChange={onChange}
      onKeyDown={(event) => event.key === "Escape" && show(undefined)}
    >
      <IconButton icon="close" label="Close search" small onClick={() => show(undefined)} />
    </TextField>
  );
}

/** Props of {@link DeleteQuestion}. */
interface DeleteProps {
  /** The lecture to delete. */
  row: HistoryRow;
  /** Deletes it. */
  onDelete: (id: number) => void;
  /** Closes the question. */
  onClose: () => void;
}

/** Asks before a transcript's files are deleted. */
function DeleteQuestion({ row, onDelete, onClose }: DeleteProps) {
  const remove = () => {
    onDelete(row.id);
    onClose();
  };
  return (
    <Dialog
      title="Delete this transcript?"
      actions={[
        { label: "Cancel", onClick: onClose },
        { label: "Delete", tone: "danger", onClick: remove },
      ]}
      onClose={onClose}
    >
      {`The text and subtitle files of ${row.title} are deleted from this computer. A kept recording stays.`}
    </Dialog>
  );
}

/** How many grey lines stand in for the lectures while they load. */
const PLACEHOLDERS = 4;

/** Grey lines where the lectures will be, and words saying they are being read. */
function LecturesLoading() {
  return (
    <section className="lectures">
      <div className="lectures-head">
        <h2>Your lectures</h2>
      </div>
      <div className="lectures-rows" aria-hidden="true">
        {Array.from({ length: PLACEHOLDERS }, (_, i) => (
          <div className="lecture-skeleton" key={i}>
            <span />
            <span />
          </div>
        ))}
      </div>
      <Loading>Loading your lectures…</Loading>
    </section>
  );
}

/** Why no list could be read at all; `folder` is where transcripts are saved (`~/Documents/...`),
 *  once known. */
function unreadableWords(folder?: string): string {
  const place = folder ? `folder ${shownFolder(folder)}` : "folder for your transcripts";
  return `${APP_NAME} could not read your list of transcripts. Check that the ${place} still exists, then try again.`;
}

/** Props of {@link Unreadable}. */
interface UnreadableProps {
  /** Why, a sentence or more for each folder. */
  reasons: readonly string[];
  /** Reads the list again. */
  onRetry: () => void;
}

/** Why lectures are missing, with a way to read them again. */
function Unreadable({ reasons, onRetry }: UnreadableProps) {
  return (
    <div className="lectures-unread">
      <div role="alert">
        {reasons.map((reason) => (
          <p key={reason}>{reason}</p>
        ))}
      </div>
      <Button onClick={onRetry}>Try again</Button>
    </div>
  );
}
