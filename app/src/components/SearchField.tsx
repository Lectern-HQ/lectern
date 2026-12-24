import type { TranscriptSearch } from "../hooks/useTranscriptSearch";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { Icon } from "./Icons";
import { TextField } from "./TextField";

/** The search in the transcript: a button, and once pressed a field with the match count,
 *  previous, next and close. Enter goes to the next match, Shift+Enter to the one before,
 *  Escape closes it. */
export function SearchField({ search }: { search: TranscriptSearch }) {
  const { found, total, step, close } = search;
  if (!search.isOpen) {
    return (
      // Back from the field, the focus goes on from the button that opened it.
      <Button tone="quiet" className="search-open" autoFocus={search.wasOpen} onClick={search.open}>
        <Icon name="search" />
        Search
      </Button>
    );
  }
  return (
    <div className="transcript-search" role="search" onKeyDown={(event) => event.key === "Escape" && close()}>
      <TextField
        size="search"
        aria-label="Search this transcript"
        autoFocus
        ref={search.input}
        value={found.query}
        onChange={search.search}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) step(event.shiftKey ? -1 : 1);
        }}
      >
        <span className="search-count" aria-live="polite">
          {found.query.trim() && (total ? `${found.current + 1} of ${total}` : "No match")}
        </span>
        {found.query.trim() && (
          <>
            <IconButton icon="chevronUp" label="Previous match" small onClick={() => step(-1)} />
            <IconButton icon="chevron" label="Next match" small onClick={() => step(1)} />
          </>
        )}
        <IconButton icon="close" label="Close search" small onClick={close} />
      </TextField>
    </div>
  );
}
