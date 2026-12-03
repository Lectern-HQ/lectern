import { useEffect, useState } from "react";

import { historyRows, logInInside, type GeneralSettings, type Transcript } from "../api/tauri";
import { LinkOutcomeBanner } from "../components/LicenceLink";
import { LicenceNotice } from "../components/LicenceNotice";
import { NeedsPlan } from "../components/NeedsPlan";
import { RecentList } from "../components/RecentList";
import { UpdateBanner } from "../components/UpdateBanner";
import type { Drops } from "../hooks/useDrops";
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
  /** Files dragged onto the window, as Rust reported them. */
  drops: Drops;
  /** Saves the answer to "delete the cookies.txt after use?". */
  onDeleteDropped: (remove: boolean) => void;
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
 *  transcript stays open only for the job it belongs to. After a failed login, "Log in
 *  with a cookies.txt instead" comes back to the main screen with the link and the guide. */
export function MainArea(props: Props) {
  const { jobs, general, drops, onDeleteDropped, onBackToStart, views, browser, updates, licence, licenceLink } = props;
  const { state, start } = jobs;
  const [readingJob, setReadingJob] = useState<string>();
  const [guideFor, setGuideFor] = useState<string>();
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
  if (state) return runningJob(props, setGuideFor, setReadingJob);
  if (past) return <TranscriptScreen transcript={past} onBack={() => setPast(undefined)} />;
  return (
    <TranscribeScreen
      onTranscribe={(link, language) => {
        setGuideFor(undefined);
        start(link, language);
      }}
      initialLink={guideFor}
      openGuide={guideFor !== undefined}
      defaultLanguage={general?.language ?? undefined}
      drops={drops}
      deleteDropped={general?.deleteDropped}
      onDeleteDropped={onDeleteDropped}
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
 *  browser (`chooseBrowser`), opens the site for the user to log in inside the app and runs the
 *  job again once logged in (`logInInside`), or goes back with the link and the cookies.txt guide. After
 *  Rust refused the job for want of a plan, the licence says why; Try again runs it again. */
function runningJob(props: Props, setGuideFor: (link: string) => void, setReadingJob: (id: string) => void) {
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
        const toGuide = () => {
          setGuideFor(state.job.source);
          props.onBackToStart();
        };
        if (action === "logInInside") return logInThenRetry(state.job.source, retry, toGuide);
        toGuide();
      }}
      onOpen={() => setReadingJob(state.job.id)}
      needsPlan={needsPlan || undefined}
    />
  );
}

/** Opens the login window for `link` and runs the job again once the user logged in there.
 *  Closed without a login, the failure stays, with its ways out. If the window cannot open,
 *  `instead` takes the other way out, the cookies.txt guide. */
function logInThenRetry(link: string, retry: () => void, instead: () => void) {
  logInInside(link).then(
    (loggedIn) => {
      if (loggedIn) retry();
    },
    () => instead(),
  );
}
