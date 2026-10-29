import type { ComponentProps, ReactNode } from "react";

import type { SettingsTab } from "./screens/settings/props";

import type { BrowserChoice } from "./api/tauri";
import { AppShell, type View } from "./components/AppShell";
import { QuitDialog } from "./components/QuitDialog";
import { useBrowsers } from "./hooks/useBrowsers";
import { useDrops } from "./hooks/useDrops";
import { useGeneralSettings, type General } from "./hooks/useGeneralSettings";
import { useHistory } from "./hooks/useHistory";
import { useJob } from "./hooks/useJob";
import { useLicence, type Licence } from "./hooks/useLicence";
import { useFirstRun, type FirstRun } from "./hooks/useFirstRun";
import { useModels } from "./hooks/useModels";
import { useQuitWhileWorking } from "./hooks/useQuitWhileWorking";
import { useUpdate, type Updates } from "./hooks/useUpdate";
import { useView, type ViewState } from "./hooks/useView";
import { chosenBrowser } from "./job/browsers";
import { hasLifetime } from "./job/licence";
import { FirstRunScreen } from "./screens/FirstRunScreen";
import { HistoryScreen } from "./screens/HistoryScreen";
import { MainArea } from "./screens/MainArea";
import { PlansScreen } from "./screens/PlansScreen";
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
  const licence = useLicence();
  const views = useView();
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
  const { shown, withoutPlans } = plansOffered(views.view, licence);
  return (
    <AppShell view={shown} onNavigate={views.navigate} withoutPlans={withoutPlans}>
      {shown === "settings" &&
        settingsScreen({ choice, choose, settings, updates, licence, views, modelBytes: models.status?.totalBytes, tab: views.settingsTab })}
      {shown === "history" && <HistoryArea />}
      {shown === "plans" && plansScreen(licence, views)}
      {shown === "transcribe" && (
        <MainArea
          jobs={jobs}
          general={settings.general}
          drops={drops}
          onDeleteDropped={settings.chooseDeleteDropped}
          onBackToStart={backToStart}
          updates={updates}
          views={views}
          browser={chosenBrowser(choice)}
          licence={licence}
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

/** The screen to show for `view`, and whether Plans is left out: a Lifetime licence has
 *  nothing left to buy, so it gets no Plans entry, and Transcribe in place of the screen. */
function plansOffered(view: View, licence: Licence): { shown: View; withoutPlans: boolean } {
  const withoutPlans = licence.licence ? hasLifetime(licence.licence) : false;
  return { shown: withoutPlans && view === "plans" ? "transcribe" : view, withoutPlans };
}

/** The Plans screen, opened from the sidebar or the licence lines. */
function plansScreen(licence: Licence, views: ViewState) {
  return (
    <PlansScreen
      licence={licence.licence}
      onBuy={licence.open}
      onEnterKey={views.openLicenceSettings}
      onTryAgain={licence.refresh}
      refreshing={licence.refreshing}
    />
  );
}
