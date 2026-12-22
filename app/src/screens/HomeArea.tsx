import { historyRows } from "../api/tauri";
import { AppShell } from "../components/AppShell";
import { Button } from "../components/Button";
import { Icon } from "../components/Icons";
import { LinkOutcomeNotice } from "../components/LicenceLink";
import { LicenceNotice } from "../components/LicenceNotice";
import { RecentList } from "../components/RecentList";
import { UpdateNotice } from "../components/UpdateNotice";
import type { AppState } from "../hooks/useApp";
import { useLoaded } from "../hooks/useLoaded";
import type { ViewState } from "../hooks/useView";
import { chosenBrowser } from "../job/browsers";
import { JobArea } from "./JobArea";
import { TranscribeScreen } from "./TranscribeScreen";

/** The home page: the running job, or the link form with the notices above it and the latest
 *  lectures under it. */
export function HomeArea({ app }: { app: AppState }) {
  return (
    <AppShell actions={<HomeActions views={app.views} />}>
      {app.jobs.state ? <JobArea app={app} /> : <LinkForm app={app} />}
    </AppShell>
  );
}

/** The home header's buttons. History is there until the page lists every lecture itself. */
function HomeActions({ views }: { views: ViewState }) {
  return (
    <>
      <Button tone="quiet" className="head-soft" onClick={views.openHistory}>
        History
      </Button>
      <Button tone="quiet" className="head-soft" onClick={views.openSettings}>
        <Icon name="settings" />
        Settings
      </Button>
    </>
  );
}

/** The page without a job: the notices, the link form and the latest lectures. */
function LinkForm({ app }: { app: AppState }) {
  const { jobs, settings, choice, licence, views } = app;
  const rows = useLoaded("recent", historyRows);
  return (
    <TranscribeScreen
      onTranscribe={jobs.start}
      defaultLanguage={settings.general?.language ?? undefined}
      browser={chosenBrowser(choice)}
      onChangeBrowser={views.openBrowserSettings}
      firstVisit={rows?.length === 0}
      notices={<Notices app={app} />}
      licence={licence.licence ?? undefined}
      onSeePlans={views.openPlans}
      onEnterKey={views.openLicenceSettings}
      onReloadLicence={licence.refresh}
      reloadingLicence={licence.refreshing}
    >
      <RecentList rows={rows} onRead={views.openTranscript} onSeeAll={views.openHistory} />
    </TranscribeScreen>
  );
}

/** The notices above the link: what came of a key from a link, an update, the licence. */
function Notices({ app }: { app: AppState }) {
  return (
    <>
      <LinkOutcomeNotice link={app.link} />
      <UpdateNotice updates={app.updates} />
      <LicenceNotice licence={app.licence} />
    </>
  );
}
