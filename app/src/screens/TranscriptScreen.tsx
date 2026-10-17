import { useEffect, useRef, useState } from "react";

import type { Transcript } from "../api/tauri";
import { ExportMenu } from "../components/ExportMenu";
import { Icon } from "../components/Icons";
import { SearchField } from "../components/SearchField";
import { TranscriptHeader } from "../components/TranscriptHeader";
import { TranscriptText } from "../components/TranscriptText";
import { useTranscriptActions } from "../hooks/useTranscriptActions";
import { countMatches } from "../job/search";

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
  const { status, copy, exportAs, show } = useTranscriptActions();
  const textRef = useRef<HTMLDivElement>(null);
  const total = transcript.passages.reduce((n, p) => n + (p.kind === "paragraph" ? countMatches(p.text, query) : 0), 0);

  useEffect(() => {
    textRef.current?.querySelector("mark.cur")?.scrollIntoView?.({ block: "center" });
  }, [current, query]);

  const step = (by: number) => total && setCurrent((c) => (c + by + total) % total);
  const search = (next: string) => {
    setQuery(next);
    setCurrent(0);
  };

  return (
    <section className="transcript screen-col">
      <TranscriptHeader transcript={transcript} onBack={onBack} />
      <div className="transcript-tools">
        <SearchField query={query} onQuery={search} current={current} total={total} onStep={step} />
        <span className="grow" />
        <button className="btn" type="button" onClick={() => copy(transcript.text)}>
          <Icon name="copy" small />
          Copy all
        </button>
        <ExportMenu onExport={(format) => exportAs(format, transcript.historyId)} />
        <button className="btn" type="button" onClick={() => show(transcript.historyId)}>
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
