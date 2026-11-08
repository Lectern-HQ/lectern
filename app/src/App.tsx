import type { ComponentProps, ReactNode } from "react";

import type { SettingsTab } from "./screens/settings/props";

import type { BrowserChoice } from "./api/tauri";
import { AppShell } from "./components/AppShell";
import { LinkQuestion } from "./components/LicenceLink";
import { QuitDialog } from "./components/QuitDialog";
import { useBrowsers } from "./hooks/useBrowsers";
import { useDrops } from "./hooks/useDrops";
import { useGeneralSettings, type General } from "./hooks/useGeneralSettings";
import { useHistory } from "./hooks/useHistory";
import { useJob } from "./hooks/useJob";
import { useLicence, type Licence } from "./hooks/useLicence";
import { useLicenceLink } from "./hooks/useLicenceLink";
import { useFirstRun, type FirstRun } from "./hooks/useFirstRun";
import { useModels } from "./hooks/useModels";
import { useQuitWhileWorking } from "./hooks/useQuitWhileWorking";
import { useUpdate, type Updates } from "./hooks/useUpdate";
import { useView, type ViewState } from "./hooks/useView";
import { chosenBrowser } from "./job/browsers";
import { FirstRunScreen } from "./screens/FirstRunScreen";
import { HistoryScreen } from "./screens/HistoryScreen";
import { MainArea } from "./screens/MainArea";
import { PlansScreen } from "./screens/PlansScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { SetupScreen } from "./screens/SetupScreen";

/** The whole window: on the first run the welcome, browser and permission screens, then
 *  the model download if it is missing, then the main screen or the running job, with
 *  Settings in the sidebar. A quit while work runs asks first, and so does a key from a
 *  `lectern://` link, once the main screen can show. */
export function App() {
  const jobs = useJob();
  const models = useModels();
  const { choice, choose } = useBrowsers();
  const settings = useGeneralSettings();
  const drops = useDrops();
  const updates = useUpdate();
  const licence = useLicence();
  const views = useView();
  const { view, settingsTab } = views;
  const link = useLicenceLink(licence, () => views.navigate("transcribe"));
  const firstRun = useFirstRun(choice);
  const { setup } = models;
  const { asking, quit, keep, work } = useQuitWhileWorking(jobs.state, setup);
  const quitDialog = asking && work && <QuitDialog work={work} onQuit={quit} onKeep={keep} />;

  if (setup.phase === "checking" || choice === undefined || settings.general === undefined) return <AppShell>{null}</AppShell>;
  // Outside the app (`choice` is null) there is no browser to choose.
  if (choice && firstRun.showing) {
    return <FirstRunScreen choice={choice} start={firstRun.start} onChoose={choose} onDone={firstRun.finish} />;
  }
  if (setup.phase !== "ready") return <SetupFrame setup={setup} models={models} firstRun={firstRun} quitDialog={quitDialog} />;
  // Leaving a finished job checks again for the models (gone missing?) and the free lectures.
  const backToStart = () => {
    jobs.reset();
    void models.check();
    licence.refresh();
  };
  return (
    <AppShell view={view} onNavigate={views.navigate}>
      {view === "settings" &&
        settingsScreen({ choice, choose, settings, updates, licence, views, modelBytes: models.status?.totalBytes, tab: settingsTab })}
      {view === "history" && <HistoryArea />}
      {view === "plans" && plansScreen(licence, views)}
      {view === "transcribe" &&
        mainArea({ jobs, settings, drops, updates, views, choice, licence, licenceLink: link, onBackToStart: backToStart })}
      <LinkQuestion link={link} />
      {quitDialog}
    </AppShell>
  );
}

/** What {@link mainArea} shows: the main screen's props, with Rust's settings and the browsers
 *  in place of the ones worked out from them. */
type MainState = Omit<ComponentProps<typeof MainArea>, "general" | "onDeleteDropped" | "browser"> & {
  /** The general settings and their calls. */
  settings: General;
  /** The installed browsers and the chosen one. */
  choice: BrowserChoice | null;
};

/** The main screen with Rust's settings and the chosen browser's name. */
function mainArea({ settings, choice, ...props }: MainState) {
  return (
    <MainArea
      {...props}
      general={settings.general ?? null}
      onDeleteDropped={settings.chooseDeleteDropped}
      browser={chosenBrowser(choice)}
    />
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
  /** The licence and its calls. */
  licence: Licence;
  /** The screen shown, to open Plans from the Licence tab. */
  views: ViewState;
  /** The speech model's size, once Rust has said. */
  modelBytes?: number;
  /** The tab shown first. */
  tab: SettingsTab;
}

/** The Settings screen with Rust's settings and the calls that change them. */
function settingsScreen({ choice, choose, settings, updates, licence, views, modelBytes, tab }: SettingsState) {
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
      licence={licence}
      onSeePlans={views.openPlans}
      modelBytes={modelBytes}
      initialTab={tab}
    />
  );
}

/** The Plans screen, opened from the sidebar or the licence lines. */
function plansScreen(licence: Licence, views: ViewState) {
  return (
    <PlansScreen
      licence={licence.licence}
      onOpen={licence.open}
      onEnterKey={views.openLicenceSettings}
      onTryAgain={licence.refresh}
      refreshing={licence.refreshing}
    />
  );
}
