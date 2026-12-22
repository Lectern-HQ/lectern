import { AppShell } from "../components/AppShell";
import type { AppState } from "../hooks/useApp";
import { SetupScreen } from "./SetupScreen";
import { WelcomeScreen } from "./WelcomeScreen";

/** Before the pages: the welcome for someone new, then the speech model's download, which also
 *  shows when the model went missing later. */
export function FirstRunArea({ app }: { app: AppState }) {
  const { setup, download, pause } = app.models;
  // Each is a page of its own, so the keyboard goes on from the new one (`AppShell`).
  if (setup.phase === "welcome") {
    return (
      <AppShell key="welcome" layout="first">
        <WelcomeScreen onStart={download} />
      </AppShell>
    );
  }
  if (setup.phase === "checking" || setup.phase === "ready") return null;
  return (
    <AppShell key="setup" layout="first">
      <SetupScreen setup={setup} onDownload={download} onPause={pause} />
    </AppShell>
  );
}
