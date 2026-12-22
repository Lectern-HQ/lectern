import { useBrowsers } from "./useBrowsers";
import { useDraft } from "./useDraft";
import { useFirstRun } from "./useFirstRun";
import { useGeneralSettings } from "./useGeneralSettings";
import { useJob } from "./useJob";
import { useLicence } from "./useLicence";
import { useLicenceLink } from "./useLicenceLink";
import { useModels } from "./useModels";
import { useQuitWhileWorking } from "./useQuitWhileWorking";
import { useUpdate } from "./useUpdate";
import { useView } from "./useView";

/** What the window is at: waiting for Rust's first answers, the first run (or a speech model
 *  gone missing), or ready for its pages. */
export type Stage = "checking" | "firstRun" | "ready";

/** Everything the window keeps while it is open, whichever page shows. Each page's area takes
 *  the whole of it and hands its screens what they draw. */
export type AppState = ReturnType<typeof useApp>;

/** The app's state from Rust and the page shown, kept in one place. */
export function useApp() {
  const jobs = useJob();
  const models = useModels();
  const { choice, choose } = useBrowsers();
  const settings = useGeneralSettings();
  const updates = useUpdate();
  const licence = useLicence();
  const views = useView();
  const draft = useDraft();
  const link = useLicenceLink(licence, views.home);
  const firstRun = useFirstRun(choice);
  const quitting = useQuitWhileWorking(jobs.state, models.setup);
  const { phase } = models.setup;
  const checking = phase === "checking" || choice === undefined || settings.general === undefined;
  const stage: Stage = checking ? "checking" : firstRun.showing || phase !== "ready" ? "firstRun" : "ready";
  /** Leaves a finished job, and checks again for the models (gone missing?) and the free lectures. */
  const leaveJob = () => {
    jobs.reset();
    void models.check();
    licence.refresh();
  };
  return { stage, jobs, models, choice, choose, settings, updates, licence, views, draft, link, firstRun, quitting, leaveJob };
}
