import type { Passage } from "../api/tauri";
import { splitMatches } from "../job/search";

/** Props of {@link TranscriptText}. */
interface Props {
  /** The paragraphs and the break, as Rust sent them. */
  passages: readonly Passage[];
  /** The search, or empty for none. */
  query: string;
  /** The number of the match to show as the current one. */
  current: number;
}

/** The transcript set for reading: a timestamp beside each paragraph, the break as one
 *  marker, and the search's matches marked. */
export function TranscriptText({ passages, query, current }: Props) {
  let seen = 0;
  return (
    <div className="reading">
      {passages.map((passage, i) => {
        if (passage.kind === "break") {
          return (
            <div className="brk" role="separator" key={i}>
              {passage.label}
            </div>
          );
        }
        const pieces = splitMatches(passage.text, query, seen);
        seen += pieces.filter((p) => p.match !== undefined).length;
        return (
          <div className="tr" key={i}>
            <span className="ts mono">{passage.clock}</span>
            <p>
              {pieces.map((piece, j) =>
                piece.match === undefined ? (
                  <span key={j}>{piece.text}</span>
                ) : (
                  <mark
                    key={j}
                    className={piece.match === current ? "hit cur" : "hit"}
                    aria-current={piece.match === current ? "true" : undefined}
                  >
                    {piece.text}
                  </mark>
                ),
              )}
            </p>
          </div>
        );
      })}
    </div>
  );
}
