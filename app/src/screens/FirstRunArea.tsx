import { AppShell } from "../components/AppShell";
import type { AppState } from "../hooks/useApp";
import { FirstRunScreen } from "./FirstRunScreen";
import { SetupScreen } from "./SetupScreen";

/** Before the pages: the first run's screens, then the speech model's download, which also
 *  shows when the model went missing later. */
export function FirstRunArea({ app }: { app: AppState }) {
  return <AppShell layout="first">{firstRunScreen(app)}</AppShell>;
}

/** The first run's screen to show now. */
function firstRunScreen({ choice, choose, firstRun, models }: AppState) {
  const { setup } = models;
  // Outside the app (`choice` is null) there is no browser to choose.
  if (choice && firstRun.showing) {
    return <FirstRunScreen choice={choice} start={firstRun.start} onChoose={choose} onDone={firstRun.finish} />;
  }
  if (setup.phase === "checking" || setup.phase === "ready") return null;
  return (
    <SetupScreen
      setup={setup}
      firstRun={firstRun.done}
      onDownload={models.download}
      onPause={models.pause}
      onBack={firstRun.back}
      onContinue={models.finish}
    />
  );
}
