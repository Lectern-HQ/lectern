import { useBrowsers } from "./useBrowsers";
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
  const settings = useGeneralSettings();
  const updates = useUpdate();
  const licence = useLicence();
  const views = useView();
  const link = useLicenceLink(licence, views.home);
  const quitting = useQuitWhileWorking(jobs.state, models.setup);
  const { phase } = models.setup;
  // The first run looks at no browser and waits for none; the pages still show the chosen one.
  const { choice, choose } = useBrowsers(phase === "ready");
  const checking =
    phase === "checking" || settings.general === undefined || (phase === "ready" && choice === undefined);
  const stage: Stage = checking ? "checking" : phase === "ready" ? "ready" : "firstRun";
  /** Leaves a finished job, and checks again for the models (gone missing?) and the free lectures. */
  const leaveJob = () => {
    jobs.reset();
    void models.check();
    licence.refresh();
  };
  return { stage, jobs, models, choice, choose, settings, updates, licence, views, link, quitting, leaveJob };
}
