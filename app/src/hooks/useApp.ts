import { useEffect, useLayoutEffect } from "react";

import { useDraft } from "./useDraft";
import { useGeneralSettings } from "./useGeneralSettings";
import { useLicence } from "./useLicence";
import { useLicenceLink } from "./useLicenceLink";
import { useModels } from "./useModels";
import { useProblemLogin } from "./useProblemLogin";
import { useQueue, type Lectures } from "./useQueue";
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
  const lectures = useQueue();
  const problemLogin = useProblemLogin(lectures);
  const models = useModels();
  const settings = useGeneralSettings();
  const updates = useUpdate();
  const licence = useLicence();
  const views = useView();
  const draft = useDraft();
  const link = useLicenceLink(licence, views.home);
  const quitting = useQuitWhileWorking(lectures, models.setup);
  const { phase } = models.setup;
  const checking = phase === "checking" || settings.general === undefined;
  const stage: Stage = checking ? "checking" : phase === "ready" ? "ready" : "firstRun";
  useFollowUp(lectures, models.check, licence.refresh);
  return { stage, lectures, problemLogin, models, settings, updates, licence, views, draft, link, quitting };
}

/** Asks Rust again for what the list has shown to be out of date: the licence once a lecture was
 *  done or no plan covers the next, and the models once one is missing. */
function useFollowUp({ queue }: Lectures, checkModels: () => Promise<void>, refreshLicence: () => void) {
  const { length } = queue.done;
  const reason = queue.pausedBy?.kind;
  useEffect(() => {
    if (length > 0) refreshLicence();
  }, [length, refreshLicence]);
  // Before it is drawn, so the page never says the old licence still covers the lecture.
  useLayoutEffect(() => {
    if (reason === "noPlan") refreshLicence();
    if (reason === "modelMissing") void checkModels();
  }, [reason, refreshLicence, checkModels]);
}
