import { IconButton } from "./IconButton";
import { TextField } from "./TextField";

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
    <TextField
      size="search"
      className="transcript-search"
      aria-label="Search in transcript"
      placeholder="Search in transcript"
      value={query}
      onChange={onQuery}
      onKeyDown={(e) => {
        if (e.key === "Enter") onStep(e.shiftKey ? -1 : 1);
      }}
    >
      {query.trim() && (
        <>
          <span className="search-count" aria-live="polite">
            {total ? `${current + 1} of ${total}` : "No match"}
          </span>
          <IconButton icon="chevronUp" label="Previous match" small onClick={() => onStep(-1)} />
          <IconButton icon="chevron" label="Next match" small onClick={() => onStep(1)} />
        </>
      )}
    </TextField>
  );
}
