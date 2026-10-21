import { useState } from "react";

import { historyRows, type GeneralSettings, type Transcript } from "../api/tauri";
import type { View } from "../components/AppShell";
import { RecentList } from "../components/RecentList";
import { UpdateBanner } from "../components/UpdateBanner";
import type { Drops } from "../hooks/useDrops";
import { useLoaded } from "../hooks/useLoaded";
import type { useJob } from "../hooks/useJob";
import type { Updates } from "../hooks/useUpdate";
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
  /** The app's updates, shown above the main screen when one is published. */
  updates?: Updates;
  /** Goes to another screen: History for See all. */
  onNavigate: (view: View) => void;
  /** Goes to Settings' Browser tab, to choose another browser. */
  onChangeBrowser: () => void;
  /** The chosen browser's name. */
  browser?: string;
}

/** The Transcribe area: the main screen, the running job, or a transcript. A job's
 *  transcript stays open only for the job it belongs to. After a failed login, "Log in
 *  with a cookies.txt instead" comes back to the main screen with the link and the guide. */
export function MainArea(props: Props) {
  const { jobs, general, drops, onDeleteDropped, onBackToStart, onNavigate, onChangeBrowser, browser, updates } = props;
  const { state, start, cancel, retry } = jobs;
  const [readingJob, setReadingJob] = useState<string>();
  const [guideFor, setGuideFor] = useState<string>();
  const [past, setPast] = useState<Transcript>();
  const rows = useLoaded(state ? undefined : "recent", historyRows);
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
        onFailureAction={(action) => {
          if (action === "chooseBrowser") return onChangeBrowser();
          setGuideFor(state.job.source);
          onBackToStart();
        }}
        onOpen={() => setReadingJob(state.job.id)}
      />
    );
  }
  if (past) return <TranscriptScreen transcript={past} onBack={() => setPast(undefined)} />;
  return (
    <TranscribeScreen
      onTranscribe={(link, language) => {
        setGuideFor(undefined);
        start(link, language);
      }}
      initialLink={guideFor}
      openGuide={guideFor !== undefined}
      defaultLanguage={general?.language ?? undefined}
      drops={drops}
      deleteDropped={general?.deleteDropped}
      onDeleteDropped={onDeleteDropped}
      browser={browser}
      onChangeBrowser={onChangeBrowser}
      firstVisit={rows?.length === 0}
      banner={updates && <UpdateBanner updates={updates} />}
    >
      <RecentList rows={rows} onRead={setPast} onSeeAll={() => onNavigate("history")} />
    </TranscribeScreen>
  );
}
