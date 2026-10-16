import { useEffect, useState } from "react";

import { AppShell } from "./components/AppShell";
import { QuitDialog } from "./components/QuitDialog";
import { useBrowsers } from "./hooks/useBrowsers";
import { useJob } from "./hooks/useJob";
import { useModels } from "./hooks/useModels";
import { useQuitRequest } from "./hooks/useQuitRequest";
import { FirstRunScreen } from "./screens/FirstRunScreen";
import { ProgressScreen } from "./screens/ProgressScreen";
import { SetupScreen } from "./screens/SetupScreen";
import { TranscribeScreen } from "./screens/TranscribeScreen";

/** The whole window: on the first run the welcome, browser and permission screens, then
 *  the model download if it is missing, then the main screen or the running job. A quit
 *  while work runs asks first. */
export function App() {
  const { state, start, cancel, reset, retry } = useJob();
  const models = useModels();
  const { choice, choose } = useBrowsers();
  const [firstRunDone, setFirstRunDone] = useState(false);
  const quitRequest = useQuitRequest();

  const { setup } = models;
  const jobRuns = state?.job.state === "running" && !state.transcript;
  const work = setup.phase === "downloading" ? "download" : jobRuns ? "transcription" : undefined;
  // The work may have ended since the Rust side asked: then nothing is lost by quitting.
  const { asking, quit, keep } = quitRequest;
  useEffect(() => {
    if (asking && !work) quit();
  }, [asking, work, quit]);
  const quitDialog = asking && work && <QuitDialog work={work} onQuit={quit} onKeep={keep} />;
  /** Leaves a finished job; the models are checked again, in case they went missing. */
  const backToStart = () => {
    reset();
    void models.check();
  };
  if (setup.phase === "checking" || choice === undefined) return <AppShell>{null}</AppShell>;
  // Outside the app (`choice` is null) there is no browser to choose.
  if (choice && choice.chosen === null && !firstRunDone) {
    return <FirstRunScreen choice={choice} onChoose={choose} onDone={() => setFirstRunDone(true)} />;
  }
  if (setup.phase !== "ready") {
    return (
      <AppShell>
        <SetupScreen setup={setup} onDownload={models.download} onPause={models.pause} />
        {quitDialog}
      </AppShell>
    );
  }

  return (
    <AppShell>
      {state ? (
        <ProgressScreen
          job={state.job}
          transcript={state.transcript}
          onCancel={cancel}
          onDone={backToStart}
          onRetry={retry}
        />
      ) : (
        <TranscribeScreen onTranscribe={start} />
      )}
      {quitDialog}
    </AppShell>
  );
}
