import { useEffect, useRef, useState } from "react";

import { exportTranscript, showTranscript, type ExportFormat, type Transcript } from "../api/tauri";
import { ExportMenu } from "../components/ExportMenu";
import { Icon } from "../components/Icons";
import { TranscriptText } from "../components/TranscriptText";
import { LANGUAGES } from "../job/languages";
import { sentence } from "../job/messages";
import { countMatches } from "../job/search";
import { formatDay, formatDuration } from "../job/units";

/** Props of {@link TranscriptScreen}. */
interface Props {
  /** The finished transcript, as Rust sent it. */
  transcript: Transcript;
  /** Called when the user goes back. */
  onBack: () => void;
}

/** The transcript to read, search, copy and export. */
export function TranscriptScreen({ transcript, onBack }: Props) {
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState(0);
  const [status, setStatus] = useState<string>();
  const textRef = useRef<HTMLDivElement>(null);
  const total = transcript.passages.reduce((n, p) => n + (p.kind === "paragraph" ? countMatches(p.text, query) : 0), 0);
  const language = LANGUAGES.find((l) => l.code === transcript.language)?.label ?? transcript.language;

  useEffect(() => {
    textRef.current?.querySelector("mark.cur")?.scrollIntoView?.({ block: "center" });
  }, [current, query]);

  const step = (by: number) => total && setCurrent((c) => (c + by + total) % total);
  const copy = () =>
    navigator.clipboard
      .writeText(transcript.text)
      .then(() => setStatus("Copied the whole transcript."))
      .catch(() => setStatus("The transcript could not be copied."));
  const show = () => showTranscript().catch((reason: unknown) => setStatus(sentence(String(reason))));
  const exportAs = (format: ExportFormat) =>
    exportTranscript(format)
      .then((place) => setStatus(place ? `Exported to ${place}.` : undefined))
      .catch((reason: unknown) => setStatus(sentence(String(reason))));

  return (
    <section className="transcript">
      <header className="transcript-head">
        <button className="btn btn-quiet btn-sm transcript-back" type="button" onClick={onBack}>
          Back
        </button>
        <h1 className="t-title serif transcript-title">{transcript.title}</h1>
        <div className="chips">
          <span className="chip">
            <Icon name="calendar" small />
            {formatDay(transcript.date)}
          </span>
          <span className="chip">{language}</span>
          <span className="chip">
            <Icon name="clock" small />
            {formatDuration(transcript.duration)}
          </span>
        </div>
      </header>

      <div className="transcript-tools">
        <label className="field transcript-search">
          <Icon name="search" small />
          <input
            className="bare"
            type="search"
            placeholder="Search in transcript"
            aria-label="Search in transcript"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCurrent(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") step(e.shiftKey ? -1 : 1);
            }}
          />
          {query.trim() && (
            <>
              <span className="t-cap mono search-count" aria-live="polite">
                {total ? `${current + 1} of ${total}` : "No match"}
              </span>
              <button className="ib ib-sm" type="button" aria-label="Previous match" onClick={() => step(-1)}>
                <Icon name="chevronUp" small />
              </button>
              <button className="ib ib-sm" type="button" aria-label="Next match" onClick={() => step(1)}>
                <Icon name="chevron" small />
              </button>
            </>
          )}
        </label>
        <span className="grow" />
        <button className="btn" type="button" onClick={() => void copy()}>
          <Icon name="copy" small />
          Copy all
        </button>
        <ExportMenu onExport={(format) => void exportAs(format)} />
        <button className="btn" type="button" onClick={() => void show()}>
          <Icon name="folder" small />
          Show in Finder
        </button>
      </div>
      {status && (
        <p className="t-cap transcript-status" role="status">
          {status}
        </p>
      )}

      <div className="transcript-body" ref={textRef}>
        <TranscriptText passages={transcript.passages} query={query} current={current} />
      </div>
    </section>
  );
}
