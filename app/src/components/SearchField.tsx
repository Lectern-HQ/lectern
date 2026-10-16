import { Icon } from "./Icons";

/** Props of {@link SearchField}. */
interface Props {
  /** The search. */
  query: string;
  /** Called with the new search as the user types. */
  onQuery: (query: string) => void;
  /** The current match's number, from 0. */
  current: number;
  /** How many matches there are. */
  total: number;
  /** Moves to the next match (1) or the one before (-1). */
  onStep: (by: number) => void;
}

/** The search in the transcript, with the match count and previous and next. Enter goes to
 *  the next match, Shift+Enter to the one before. */
export function SearchField({ query, onQuery, current, total, onStep }: Props) {
  return (
    <label className="field transcript-search">
      <Icon name="search" small />
      <input
        className="bare"
        type="search"
        placeholder="Search in transcript"
        aria-label="Search in transcript"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onStep(e.shiftKey ? -1 : 1);
        }}
      />
      {query.trim() && (
        <>
          <span className="t-cap mono search-count" aria-live="polite">
            {total ? `${current + 1} of ${total}` : "No match"}
          </span>
          <button className="ib ib-sm" type="button" aria-label="Previous match" onClick={() => onStep(-1)}>
            <Icon name="chevronUp" small />
          </button>
          <button className="ib ib-sm" type="button" aria-label="Next match" onClick={() => onStep(1)}>
            <Icon name="chevron" small />
          </button>
        </>
      )}
    </label>
  );
}
