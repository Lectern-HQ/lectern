import { useDeferredValue } from "react";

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
import { useTranscriptSearch } from "../hooks/useTranscriptSearch";

/** Props of {@link TranscriptScreen}. */
interface Props {
  /** The finished transcript, as Rust sent it. */
  transcript: Transcript;
  /** The way back to the page it was opened from. */
  back: Back;
}

/** The transcript to read, search, copy and save a copy of. */
export function TranscriptScreen({ transcript, back }: Props) {
  const { notice, copied, copy, exportAs, show } = useTranscriptActions();
  const search = useTranscriptSearch(transcript.passages);
  // The field keeps up with the typing; the marks in a long text follow.
  const found = useDeferredValue(search.found);
  const actions = (
    <>
      <SearchField search={search} />
      <Button className="copy-all" onClick={() => copy(transcript.text)}>
        {copied ? "Copied" : "Copy all"}
      </Button>
      <ExportMenu
        button={(props) => (
          <Button {...props}>
            Save a copy
            <Icon name="chevron" small />
          </Button>
        )}
        onExport={(format) => exportAs(format, transcript.historyId)}
      />
    </>
  );
  return (
    <AppShell layout="reading" back={back} actions={actions}>
      <TranscriptHeader transcript={transcript} onShow={() => show(transcript.historyId)} />
      <TranscriptText passages={transcript.passages} found={found} />
      {/* The button says it to the eye, this to a screen reader. */}
      <span className="sr-only" role="status">
        {copied && notice?.text}
      </span>
      <Toast note={copied ? undefined : notice} />
    </AppShell>
  );
}
