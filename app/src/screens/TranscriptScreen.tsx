import { useEffect, useRef, useState } from "react";

import type { Transcript } from "../api/tauri";
import { AppShell, type Back } from "../components/AppShell";
import { Button } from "../components/Button";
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
  /** The way back to the page it was opened from. */
  back: Back;
}

/** The transcript to read, search, copy and export. */
export function TranscriptScreen({ transcript, back }: Props) {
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
    <AppShell layout="reading" back={back}>
      <section className="transcript">
        <TranscriptHeader transcript={transcript} />
        <div className="transcript-tools">
          <SearchField query={query} onQuery={search} current={current} total={total} onStep={step} />
          <span className="grow" />
          <Button onClick={() => copy(transcript.text)}>
            <Icon name="copy" small />
            Copy all
          </Button>
          <ExportMenu
            button={(props) => (
              <Button {...props}>
                Export
                <Icon name="chevron" small />
              </Button>
            )}
            onExport={(format) => exportAs(format, transcript.historyId)}
          />
          <Button onClick={() => show(transcript.historyId)}>
            <Icon name="folder" small />
            {showInFolderLabel()}
          </Button>
        </div>
        <div ref={textRef}>
          <TranscriptText passages={transcript.passages} query={query} current={current} />
        </div>
        <Toast note={notice} />
      </section>
    </AppShell>
  );
}
