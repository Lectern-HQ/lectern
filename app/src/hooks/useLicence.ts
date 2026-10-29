import { useCallback, useEffect, useState } from "react";

import {
  activateLicence,
  licenceStatus,
  openPlanPage,
  removeLicence,
  renewLicence,
  type LicenceView,
  type PlanPage,
} from "../api/tauri";
import { useSaved } from "./useSaved";

/** The one thing `useLicence` loads; any stable value works as the key. */
const LICENCE = "licence";

/** How often an open window asks Rust to renew; Rust asks online only when a renewal is due. */
const RENEW_EVERY_MS = 60 * 60 * 1000;

/** The licence, and ways to change it. */
export interface Licence {
  /** The licence as Rust has it; `undefined` while loading, `null` when it could not be loaded. */
  licence: LicenceView | null | undefined;
  /** Whether Rust is asking the licence service to renew a Monthly or Yearly key right now. */
  renewing: boolean;
  /** Whether the user closed the main screen's notice in this run. */
  dismissed: boolean;
  /** Has Rust check and save a key. Resolves to Rust's words if it refused it. */
  activate: (key: string) => Promise<string | undefined>;
  /** Has Rust remove the saved key. */
  remove: () => Promise<void>;
  /** Has Rust open a plan's payment page, or the page to manage a plan, in the browser. */
  open: (page: PlanPage) => void;
  /** Closes the main screen's notice until the app opens again. */
  dismiss: () => void;
  /** Loads the licence from Rust again: after a job that may have used a free lecture or
   *  that Rust refused, or to ask for the Keychain again. */
  refresh: () => void;
}

/** The licence: loaded from Rust, renewed when the app opens and every hour after. */
export function useLicence(): Licence {
  const { value, save } = useSaved(LICENCE, licenceStatus);
  const [renewing, setRenewing] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const renew = useCallback(() => {
    // Rust's word that it asks may come after its answer; then it is not renewing any more.
    let answered = false;
    const asking = () => setRenewing(!answered);
    void save(renewLicence(asking)).finally(() => {
      answered = true;
      setRenewing(false);
    });
  }, [save]);
  useEffect(() => {
    renew();
    const timer = setInterval(renew, RENEW_EVERY_MS);
    return () => clearInterval(timer);
  }, [renew]);
  const activate = useCallback(
    async (key: string) => {
      const refused = await save(activateLicence(key));
      // A key that is due or has ended may have been paid for since; Rust checks.
      if (refused === undefined) renew();
      return refused;
    },
    [save, renew],
  );
  const remove = useCallback(() => save(removeLicence()).then(() => undefined), [save]);
  // The browser coming up is the answer; if it does not, pressing again is all there is to do.
  const open = useCallback((page: PlanPage) => void openPlanPage(page).catch(() => undefined), []);
  const refresh = useCallback(() => void save(licenceStatus()), [save]);
  return { licence: value, renewing, dismissed, activate, remove, open, dismiss: () => setDismissed(true), refresh };
}
