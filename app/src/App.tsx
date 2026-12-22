import type { ComponentType } from "react";

import { AppShell } from "./components/AppShell";
import { LinkQuestion } from "./components/LicenceLink";
import { QuitDialog } from "./components/QuitDialog";
import { useApp, type AppState } from "./hooks/useApp";
import type { View } from "./hooks/useView";
import { FirstRunArea } from "./screens/FirstRunArea";
import { HistoryArea } from "./screens/HistoryArea";
import { HomeArea } from "./screens/HomeArea";
import { PlansArea } from "./screens/PlansArea";
import { PrivacyArea } from "./screens/PrivacyArea";
import { SettingsArea } from "./screens/SettingsArea";
import { TranscriptArea } from "./screens/TranscriptArea";

/** The area that draws each page. */
const AREAS: Readonly<Record<View, ComponentType<{ app: AppState }>>> = {
  home: HomeArea,
  history: HistoryArea,
  transcript: TranscriptArea,
  settings: SettingsArea,
  privacy: PrivacyArea,
  plans: PlansArea,
};

/** The whole window: nothing until Rust has answered, the first run, then the page the user is
 *  on. A quit while work runs asks first, and so does a key from a `lectern://` link, once the
 *  pages can show. */
export function App() {
  const app = useApp();
  const { stage, views, link, quitting } = app;
  const { asking, work, quit, keep } = quitting;
  const Area = AREAS[views.view];
  return (
    <>
      {stage === "checking" && <AppShell layout="first">{null}</AppShell>}
      {stage === "firstRun" && <FirstRunArea app={app} />}
      {stage === "ready" && <Area app={app} />}
      {stage === "ready" && <LinkQuestion link={link} />}
      {asking && work && <QuitDialog work={work} onQuit={quit} onKeep={keep} />}
    </>
  );
}
