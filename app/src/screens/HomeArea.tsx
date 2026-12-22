import { AppShell } from "../components/AppShell";
import { Button } from "../components/Button";
import { FirstSteps } from "../components/FirstSteps";
import { Icon } from "../components/Icons";
import type { AppState } from "../hooks/useApp";
import { JobArea } from "./JobArea";
import { LecturesArea } from "./LecturesArea";
import { TranscribeScreen } from "./TranscribeScreen";

/** The home page: the running job, or the link form with the notice above it and the user's
 *  lectures under it. */
export function HomeArea({ app }: { app: AppState }) {
  return (
    <AppShell actions={<HomeActions app={app} />}>
      {app.jobs.state ? (
        <JobArea app={app} />
      ) : (
        <TranscribeScreen app={app}>
          {(untouched) => (
            <LecturesArea app={app} empty={untouched && <FirstSteps licence={app.licence.licence} />} />
          )}
        </TranscribeScreen>
      )}
    </AppShell>
  );
}

/** The home header's buttons: a newer version, when one can be installed now, and Settings.
 *  An update restarts the app, so it is not offered during a job. */
function HomeActions({ app: { jobs, updates, views } }: { app: AppState }) {
  const { status, progress, problem, install } = updates;
  const version = !jobs.state && !progress && !problem && status?.kind === "available" ? status.version : undefined;
  return (
    <>
      {version && (
        <Button tone="quiet" onClick={install}>
          Update to {version}
        </Button>
      )}
      <Button tone="quiet" className="head-soft" onClick={views.openSettings}>
        <Icon name="settings" />
        Settings
      </Button>
    </>
  );
}
