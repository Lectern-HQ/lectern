import { useEffect } from "react";

import { AppShell } from "./components/AppShell";
import { useAppInfo } from "./hooks/useAppInfo";
import { useJob } from "./hooks/useJob";
import { useModels } from "./hooks/useModels";
import { ProgressScreen } from "./screens/ProgressScreen";
import { SetupScreen } from "./screens/SetupScreen";
import { TranscribeScreen } from "./screens/TranscribeScreen";

/** The whole window: the model download on first run, then the main screen or the
 *  progress of the running job. */
export function App() {
  const info = useAppInfo();
  const { state, start, cancel, reset, retry } = useJob();
  const models = useModels();

  useEffect(() => {
    if (info) document.title = info.name;
  }, [info]);

  const { setup } = models;
  /** Leaves a finished job; the models are checked again, in case they went missing. */
  const backToStart = () => {
    reset();
    void models.check();
  };
  if (setup.phase === "checking") return <AppShell>{null}</AppShell>;
  if (setup.phase !== "ready") {
    return (
      <AppShell>
        <SetupScreen setup={setup} onDownload={models.download} onPause={models.pause} />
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
    </AppShell>
  );
}
