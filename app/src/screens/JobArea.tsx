import { useEffect } from "react";

import { logInInside } from "../api/tauri";
import { NeedsPlan } from "../components/NeedsPlan";
import type { AppState } from "../hooks/useApp";
import type { FailureAction } from "../job/failures";
import { ProgressScreen } from "./ProgressScreen";

/** The job on the home page, while it runs and until the user leaves it. After Rust refused it
 *  for want of a plan, the licence says why; Try again runs it again. */
export function JobArea({ app }: { app: AppState }) {
  const { jobs, licence, views, leaveJob } = app;
  const { state, cancel, retry } = jobs;
  // Rust refused the job, so the window's licence was out of date: load it to say why, once
  // for each refused job.
  const refusedJob = state?.job.failure?.kind === "noPlan" ? state.job.id : undefined;
  const reload = licence.refresh;
  useEffect(() => {
    if (refusedJob) reload();
  }, [refusedJob, reload]);
  if (!state) return null;
  const { job, transcript } = state;
  const view = licence.licence;
  /** After a failed login: opens Settings to choose a browser, or the site to log in to. */
  const onFailureAction = (action: FailureAction) =>
    action === "chooseBrowser" ? views.openBrowserSettings() : logInThenRetry(job.source, retry);
  return (
    <ProgressScreen
      job={job}
      transcript={transcript}
      onCancel={cancel}
      onDone={leaveJob}
      onRetry={retry}
      onFailureAction={onFailureAction}
      onOpen={() => transcript && views.openTranscript(transcript)}
      needsPlan={
        view && !view.mayTranscribe ? (
          <NeedsPlan licence={view} onSeePlans={views.openPlans} onEnterKey={views.openLicenceSettings} onTryAgain={retry} />
        ) : undefined
      }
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
