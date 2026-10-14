import { useEffect } from "react";

import { AppShell } from "./components/AppShell";
import { useAppInfo } from "./hooks/useAppInfo";
import { useJob } from "./hooks/useJob";
import { ProgressScreen } from "./screens/ProgressScreen";
import { TranscribeScreen } from "./screens/TranscribeScreen";

export function App() {
  const info = useAppInfo();
  const { state, start, cancel, reset } = useJob();

  useEffect(() => {
    if (info) document.title = info.name;
  }, [info]);

  return (
    <AppShell>
      {state ? (
        <ProgressScreen job={state.job} transcript={state.transcript} onCancel={cancel} onDone={reset} />
      ) : (
        <TranscribeScreen onTranscribe={start} />
      )}
    </AppShell>
  );
}
