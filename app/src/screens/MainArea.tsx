import { useState } from "react";

import type { GeneralSettings } from "../api/tauri";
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
}

/** The Transcribe area: the main screen, the running job, or its transcript. The transcript
 *  stays open only for the job it belongs to. */
export function MainArea({ jobs, general, drops, onDeleteDropped, onBackToStart }: Props) {
  const { state, start, cancel, retry } = jobs;
  const [readingJob, setReadingJob] = useState<string>();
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
  return (
    <TranscribeScreen
      onTranscribe={start}
      defaultLanguage={general?.language ?? undefined}
      drops={drops}
      deleteDropped={general?.deleteDropped}
      onDeleteDropped={onDeleteDropped}
    />
  );
}
