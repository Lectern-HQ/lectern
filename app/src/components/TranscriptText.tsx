import { memo, useEffect, useRef } from "react";

import type { Passage } from "../api/tauri";
import type { Found } from "../hooks/useTranscriptSearch";
import { splitMatches } from "../job/search";

/** Props of {@link TranscriptText}. */
interface Props {
  /** The paragraphs and the break, as Rust sent them. */
  passages: readonly Passage[];
  /** The search and its current match, which is scrolled to. */
  found: Found;
}

/** The transcript set for reading: a timestamp beside each paragraph, the break as one
 *  marker, and the search's matches marked. Drawn again only for another search or match. */
export const TranscriptText = memo(function TranscriptText({ passages, found }: Props) {
  const text = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // jsdom has no scrollIntoView.
    text.current?.querySelector("mark.cur")?.scrollIntoView?.({ block: "center" });
  }, [found]);
  let before = 0;
  return (
    <div className="passages" ref={text}>
      {passages.map((passage, i) => {
        if (passage.kind === "break") {
          return (
            <div className="brk" role="separator" key={i}>
              {passage.label}
            </div>
          );
        }
        const count = found.counts[i] ?? 0;
        const current = found.current - before;
        before += count;
        // A paragraph gets only what it shows of the search, so the others are not redrawn.
        return (
          <Paragraph
            key={i}
            clock={passage.clock}
            text={passage.text}
            query={count ? found.query : ""}
            current={current >= 0 && current < count ? current : undefined}
          />
        );
      })}
      {passages.length === 0 && <p className="no-speech">No speech was found in this recording.</p>}
    </div>
  );
});

/** Props of {@link Paragraph}. */
interface ParagraphProps {
  /** When it was said, for example `0:38:41`. */
  clock: string;
  /** What was said. */
  text: string;
  /** The search, or empty if nothing in this paragraph matches it. */
  query: string;
  /** Which of its matches is the current one, from 0, if one is. */
  current?: number;
}

/** One paragraph beside its time, its matches marked. */
const Paragraph = memo(function Paragraph({ clock, text, query, current }: ParagraphProps) {
  return (
    <div className="tr">
      <span className="ts">{clock}</span>
      <p>
        {splitMatches(text, query).map((piece, i) => {
          if (i % 2 === 0) return piece;
          const isCurrent = (i - 1) / 2 === current;
          return (
            <mark key={i} className={isCurrent ? "hit cur" : "hit"} aria-current={isCurrent || undefined}>
              {piece}
            </mark>
          );
        })}
      </p>
    </div>
  );
});
