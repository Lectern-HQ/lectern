import { useState } from "react";

import type { GeneralSettings, Transcript } from "../api/tauri";
import type { View } from "../components/AppShell";
import { RecentList } from "../components/RecentList";
import type { Drops } from "../hooks/useDrops";
import type { useJob } from "../hooks/useJob";
import { ProgressScreen } from "./ProgressScreen";
import { TranscribeScreen } from "./TranscribeScreen";
import { TranscriptScreen } from "./TranscriptScreen";

/** Props of {@link MainArea}. */
interface Props {
  /** The job and its controls. */
  jobs: ReturnType<typeof useJob>;
  /** The settings, as Rust has them. */
  general: GeneralSettings | null;
  /** Files dragged onto the window, as Rust reported them. */
  drops: Drops;
  /** Saves the answer to "delete the cookies.txt after use?". */
  onDeleteDropped: (remove: boolean) => void;
  /** Leaves a finished job. */
  onBackToStart: () => void;
  /** Goes to another screen: History for See all, Settings to change the browser. */
  onNavigate: (view: View) => void;
  /** The chosen browser's name. */
  browser?: string;
}

/** The Transcribe area: the main screen, the running job, or a transcript. A job's
 *  transcript stays open only for the job it belongs to. */
export function MainArea(props: Props) {
  const { jobs, general, drops, onDeleteDropped, onBackToStart, onNavigate, browser } = props;
  const { state, start, cancel, retry } = jobs;
  const [readingJob, setReadingJob] = useState<string>();
  const [past, setPast] = useState<Transcript>();
  if (state?.transcript && readingJob === state.job.id) {
    return <TranscriptScreen transcript={state.transcript} onBack={() => setReadingJob(undefined)} />;
  }
  if (state) {
    return (
      <ProgressScreen
        job={state.job}
        transcript={state.transcript}
        onCancel={cancel}
        onDone={onBackToStart}
        onRetry={retry}
        onOpen={() => setReadingJob(state.job.id)}
      />
    );
  }
  if (past) return <TranscriptScreen transcript={past} onBack={() => setPast(undefined)} />;
  return (
    <TranscribeScreen
      onTranscribe={start}
      defaultLanguage={general?.language ?? undefined}
      drops={drops}
      deleteDropped={general?.deleteDropped}
      onDeleteDropped={onDeleteDropped}
      browser={browser}
      onChangeBrowser={() => onNavigate("settings")}
    >
      <RecentList onRead={setPast} onSeeAll={() => onNavigate("history")} browser={browser} />
    </TranscribeScreen>
  );
}
