import type { ComponentProps, ReactNode } from "react";

import type { SettingsTab } from "./screens/settings/props";

import type { BrowserChoice } from "./api/tauri";
import { AppShell } from "./components/AppShell";
import { QuitDialog } from "./components/QuitDialog";
import { useBrowsers } from "./hooks/useBrowsers";
import { useDrops } from "./hooks/useDrops";
import { useGeneralSettings, type General } from "./hooks/useGeneralSettings";
import { useHistory } from "./hooks/useHistory";
import { useJob } from "./hooks/useJob";
import { useFirstRun, type FirstRun } from "./hooks/useFirstRun";
import { useModels } from "./hooks/useModels";
import { useQuitWhileWorking } from "./hooks/useQuitWhileWorking";
import { useUpdate, type Updates } from "./hooks/useUpdate";
import { useView } from "./hooks/useView";
import { chosenBrowser } from "./job/browsers";
import { FirstRunScreen } from "./screens/FirstRunScreen";
import { HistoryScreen } from "./screens/HistoryScreen";
import { MainArea } from "./screens/MainArea";
import { SettingsScreen } from "./screens/SettingsScreen";
import { SetupScreen } from "./screens/SetupScreen";

/** The whole window: on the first run the welcome, browser and permission screens, then
 *  the model download if it is missing, then the main screen or the running job, with
 *  Settings in the sidebar. A quit while work runs asks first. */
export function App() {
  const jobs = useJob();
  const models = useModels();
  const { choice, choose } = useBrowsers();
  const settings = useGeneralSettings();
  const drops = useDrops();
  const updates = useUpdate();
  const { view, settingsTab, navigate, openBrowserSettings } = useView();
  const firstRun = useFirstRun(choice);
  const { setup } = models;
  const { asking, quit, keep, work } = useQuitWhileWorking(jobs.state, setup);
  const quitDialog = asking && work && <QuitDialog work={work} onQuit={quit} onKeep={keep} />;
  const { general } = settings;

  if (setup.phase === "checking" || choice === undefined || general === undefined) return <AppShell>{null}</AppShell>;
  // Outside the app (`choice` is null) there is no browser to choose.
  if (choice && firstRun.showing) {
    return <FirstRunScreen choice={choice} start={firstRun.start} onChoose={choose} onDone={firstRun.finish} />;
  }
  if (setup.phase !== "ready") return <SetupFrame setup={setup} models={models} firstRun={firstRun} quitDialog={quitDialog} />;
  // Leaving a finished job checks the models again, in case they went missing.
  const backToStart = () => {
    jobs.reset();
    void models.check();
  };
  return (
    <AppShell view={view} onNavigate={navigate}>
      {view === "settings" &&
        settingsScreen({ choice, choose, settings, updates, modelBytes: models.status?.totalBytes, tab: settingsTab })}
      {view === "history" && <HistoryArea />}
      {view === "transcribe" && (
        <MainArea
          jobs={jobs}
          general={general}
          drops={drops}
          onDeleteDropped={settings.chooseDeleteDropped}
          onBackToStart={backToStart}
          updates={updates}
          onNavigate={navigate}
          onChangeBrowser={openBrowserSettings}
          browser={chosenBrowser(choice)}
        />
      )}
      {quitDialog}
    </AppShell>
  );
}

/** Props of {@link SetupFrame}. */
interface SetupFrameProps {
  /** Where the model download is, once Rust has checked. */
  setup: ComponentProps<typeof SetupScreen>["setup"];
  /** The download's calls. */
  models: ReturnType<typeof useModels>;
  /** The first run, whose last step this is if the user went through it. */
  firstRun: FirstRun;
  /** The quit question, while it is asked. */
  quitDialog: ReactNode;
}

/** The model download, without the sidebar, and the quit question if it is asked. */
function SetupFrame(props: SetupFrameProps) {
  const { setup, models, firstRun, quitDialog } = props;
  return (
    <div className="frame">
      <SetupScreen
        setup={setup}
        firstRun={firstRun.done}
        onDownload={models.download}
        onPause={models.pause}
        onBack={firstRun.back}
        onContinue={models.finish}
      />
      {quitDialog}
    </div>
  );
}

/** The History screen, loaded from Rust each time it is shown. */
function HistoryArea() {
  return <HistoryScreen history={useHistory()} />;
}

/** What {@link settingsScreen} shows: Rust's settings and the app's state they sit next to. */
interface SettingsState {
  /** The installed browsers and the chosen one. */
  choice: BrowserChoice | null;
  /** Saves the chosen browser. */
  choose: (id: string) => Promise<void>;
  /** The general settings and their calls. */
  settings: General;
  /** The app's updates. */
  updates: Updates;
  /** The speech model's size, once Rust has said. */
  modelBytes?: number;
  /** The tab shown first. */
  tab: SettingsTab;
}

/** The Settings screen with Rust's settings and the calls that change them. */
function settingsScreen({ choice, choose, settings, updates, modelBytes, tab }: SettingsState) {
  return (
    <SettingsScreen
      choice={choice}
      onChooseBrowser={(id) => void choose(id)}
      general={settings.general ?? null}
      onChooseLanguage={(code) => void settings.chooseLanguage(code)}
      onChooseFolder={settings.chooseOutputFolder}
      onKeepMedia={(keep) => void settings.chooseKeepMedia(keep)}
      onDeleteDropped={(remove) => void settings.chooseDeleteDropped(remove)}
      updates={updates}
      modelBytes={modelBytes}
      initialTab={tab}
    />
  );
}
