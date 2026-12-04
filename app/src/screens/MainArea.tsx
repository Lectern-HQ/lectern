import { useEffect, useState } from "react";

import { historyRows, logInInside, type GeneralSettings, type Transcript } from "../api/tauri";
import { LinkOutcomeBanner } from "../components/LicenceLink";
import { LicenceNotice } from "../components/LicenceNotice";
import { NeedsPlan } from "../components/NeedsPlan";
import { RecentList } from "../components/RecentList";
import { UpdateBanner } from "../components/UpdateBanner";
import { useLoaded } from "../hooks/useLoaded";
import type { useJob } from "../hooks/useJob";
import type { Licence } from "../hooks/useLicence";
import type { LicenceLink } from "../hooks/useLicenceLink";
import type { Updates } from "../hooks/useUpdate";
import type { ViewState } from "../hooks/useView";
import { ProgressScreen } from "./ProgressScreen";
import { TranscribeScreen } from "./TranscribeScreen";
import { TranscriptScreen } from "./TranscriptScreen";

/** Props of {@link MainArea}. */
interface Props {
  /** The job and its controls. */
  jobs: ReturnType<typeof useJob>;
  /** The settings, as Rust has them. */
  general: GeneralSettings | null;
  /** Leaves a finished job. */
  onBackToStart: () => void;
  /** The app's updates, shown above the main screen when one is published. */
  updates?: Updates;
  /** The screen shown: History for See all, Settings to change the browser or enter a key, Plans. */
  views: ViewState;
  /** The chosen browser's name. */
  browser?: string;
  /** The licence, for the free lectures line, the notice and Transcribe without a plan. */
  licence?: Licence;
  /** A key a `lectern://` link opened: what came of activating it shows above the main screen. */
  licenceLink?: LicenceLink;
}

/** The Transcribe area: the main screen, the running job, or a transcript. A job's
 *  transcript stays open only for the job it belongs to. */
export function MainArea(props: Props) {
  const { jobs, general, onBackToStart, views, browser, updates, licence, licenceLink } = props;
  const { state, start } = jobs;
  const [readingJob, setReadingJob] = useState<string>();
  const [past, setPast] = useState<Transcript>();
  const rows = useLoaded(state ? undefined : "recent", historyRows);
  // Rust refused the job, so the window's licence was out of date: load it to say why, once
  // for each refused job.
  const refusedJob = state?.job.failure?.kind === "noPlan" ? state.job.id : undefined;
  const reload = licence?.refresh;
  useEffect(() => {
    if (refusedJob) reload?.();
  }, [refusedJob, reload]);
  if (state?.transcript && readingJob === state.job.id) {
    return <TranscriptScreen transcript={state.transcript} ready onBack={onBackToStart} />;
  }
  if (state) return runningJob(props, setReadingJob);
  if (past) return <TranscriptScreen transcript={past} onBack={() => setPast(undefined)} />;
  return (
    <TranscribeScreen
      onTranscribe={start}
      defaultLanguage={general?.language ?? undefined}
      browser={browser}
      onChangeBrowser={views.openBrowserSettings}
      firstVisit={rows?.length === 0}
      banner={<Banners updates={updates} licence={licence} licenceLink={licenceLink} />}
      licence={licence?.licence ?? undefined}
      onSeePlans={views.openPlans}
      onEnterKey={views.openLicenceSettings}
      onReloadLicence={licence?.refresh}
      reloadingLicence={licence?.refreshing}
    >
      <RecentList rows={rows} onRead={setPast} onSeeAll={() => views.navigate("history")} />
    </TranscribeScreen>
  );
}

/** The notices above the main screen: what came of a key from a link, an update, the licence. */
function Banners({ updates, licence, licenceLink }: Pick<Props, "updates" | "licence" | "licenceLink">) {
  return (
    <>
      {licenceLink && <LinkOutcomeBanner link={licenceLink} />}
      {updates && <UpdateBanner updates={updates} />}
      {licence && <LicenceNotice licence={licence} />}
    </>
  );
}

/** The running job's screen. After a failed login, its action opens Settings to choose a
 *  browser (`chooseBrowser`), or opens the site for the user to log in inside the app and runs
 *  the job again once logged in (`logInInside`). After Rust refused the job for want of a
 *  plan, the licence says why; Try again runs it again. */
function runningJob(props: Props, setReadingJob: (id: string) => void) {
  const { state, cancel, retry } = props.jobs;
  if (!state) return null;
  const view = props.licence?.licence;
  const needsPlan = view && !view.mayTranscribe && (
    <NeedsPlan
      licence={view}
      onSeePlans={props.views.openPlans}
      onEnterKey={props.views.openLicenceSettings}
      onTryAgain={retry}
    />
  );
  return (
    <ProgressScreen
      job={state.job}
      transcript={state.transcript}
      onCancel={cancel}
      onDone={props.onBackToStart}
      onRetry={retry}
      onFailureAction={(action) => {
        if (action === "chooseBrowser") return props.views.openBrowserSettings();
        logInThenRetry(state.job.source, retry);
      }}
      onOpen={() => setReadingJob(state.job.id)}
      needsPlan={needsPlan || undefined}
    />
  );
}

/** Opens the login window for `link` and runs the job again once the user logged in there.
 *  Closed without a login, or when the window could not open, the failure stays, with its
 *  ways out. */
function logInThenRetry(link: string, retry: () => void) {
  logInInside(link).then(
    (loggedIn) => {
      if (loggedIn) retry();
    },
    () => undefined,
  );
}
