import { useEffect, useRef, useState } from "react";

import type { Transcript } from "../api/tauri";
import { ExportMenu } from "../components/ExportMenu";
import { Icon } from "../components/Icons";
import { SearchField } from "../components/SearchField";
import { Toast } from "../components/Toast";
import { TranscriptHeader } from "../components/TranscriptHeader";
import { TranscriptText } from "../components/TranscriptText";
import { useTranscriptActions } from "../hooks/useTranscriptActions";
import { showInFolderLabel } from "../job/platform";
import { countMatches } from "../job/search";

/** Props of {@link TranscriptScreen}. */
interface Props {
  /** The finished transcript, as Rust sent it. */
  transcript: Transcript;
  /** Whether it was just made: the top says so and leads to another lecture. */
  ready?: boolean;
  /** The link back when it was opened from a list, for example "Back to History". */
  backLabel?: string;
  /** Called when the user goes back, or on to another lecture when it is ready. */
  onBack: () => void;
}

/** The transcript to read, search, copy and export. */
export function TranscriptScreen({ transcript, ready, backLabel = "Back", onBack }: Props) {
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState(0);
  const { notice, copy, exportAs, show } = useTranscriptActions();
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
      <TranscriptHeader transcript={transcript} ready={ready} backLabel={backLabel} onBack={onBack} />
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
          {showInFolderLabel()}
        </button>
      </div>
      <div className="transcript-body" ref={textRef}>
        <TranscriptText passages={transcript.passages} query={query} current={current} />
      </div>
      <Toast notice={notice} />
    </section>
  );
}
