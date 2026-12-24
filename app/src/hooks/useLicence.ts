import { useCallback, useEffect, useRef, useState } from "react";

import {
  activateLicence,
  activateLink,
  licenceStatus,
  openPlanPage,
  removeLicence,
  renewLicence,
  type LicenceView,
  type PlanPage,
} from "../api/tauri";
import { useSaved, type Saved } from "./useSaved";

/** The one thing `useLicence` loads; any stable value works as the key. */
const LICENCE = "licence";

/** How often an open window asks Rust to renew; Rust asks online only when a renewal is due. */
const RENEW_EVERY_MS = 60 * 60 * 1000;

/** The licence, and ways to change it. */
export interface Licence {
  /** The licence as Rust has it; `undefined` while loading, `null` when it could not be loaded. */
  licence: LicenceView | null | undefined;
  /** Whether Rust is asking the licence service to renew the key right now. */
  renewing: boolean;
  /** Whether the user closed the main screen's notice in this run. */
  dismissed: boolean;
  /** Has Rust check and save a key. Resolves to Rust's words if it refused it. */
  activate: (key: string) => Promise<string | undefined>;
  /** Has Rust activate the key link `id` opened, as `activate` does. Resolves to Rust's words if it refused it. */
  activateLink: (id: number) => Promise<string | undefined>;
  /** Has Rust remove the saved key. Resolves to Rust's reason if it could not. */
  remove: () => Promise<string | undefined>;
  /** Has Rust open a plan's payment page, or the page to manage a plan, in the browser. */
  open: (page: PlanPage) => void;
  /** Closes the main screen's notice until the app opens again. */
  dismiss: () => void;
  /** Loads the licence from Rust again: after a job that may have used a free lecture or
   *  that Rust refused, or to ask for the Keychain again. Does nothing while it is loading. */
  refresh: () => void;
  /** Whether `refresh` is loading the licence, which may wait on the Keychain's question. */
  refreshing: boolean;
  /** Whether `refresh` could not load it, so `licence` may be out of date. */
  stale: boolean;
}

/** Renewing, and whether Rust is asking the licence service right now. */
function useRenewal(save: Saved<LicenceView>["save"]) {
  const [renewing, setRenewing] = useState(false);
  // Calls may overlap (the hourly one, one after a key is activated): renewing until all
  // that asked have answered.
  const asking = useRef(0);
  const renew = useCallback(() => {
    let answered = false;
    let counted = false;
    // Rust's word that it asks may come after its answer; then it is not asking any more.
    const onAsking = () => {
      if (answered || counted) return;
      counted = true;
      asking.current += 1;
      setRenewing(true);
    };
    void save(renewLicence(onAsking)).finally(() => {
      answered = true;
      if (counted) asking.current -= 1;
      setRenewing(asking.current > 0);
    });
  }, [save]);
  return { renewing, renew };
}

/** Loading the licence again, one load at a time so the Keychain's questions never pile up.
 *  `save` is the one given, which also says that the licence is up to date again. */
function useRefresh(put: Saved<LicenceView>["save"]) {
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState(false);
  const save = useCallback(
    async (saving: Promise<LicenceView>) => {
      const refused = await put(saving);
      if (refused === undefined) setStale(false);
      return refused;
    },
    [put],
  );
  const loading = useRef(false);
  const refresh = useCallback(() => {
    if (loading.current) return;
    loading.current = true;
    setRefreshing(true);
    void save(licenceStatus()).then((refused) => {
      loading.current = false;
      setRefreshing(false);
      setStale(refused !== undefined);
    });
  }, [save]);
  return { refreshing, refresh, stale, save };
}

/** The licence: loaded from Rust, renewed when the app opens and every hour after. */
export function useLicence(): Licence {
  const { value, save: put } = useSaved(LICENCE, licenceStatus);
  const { refreshing, refresh, stale, save } = useRefresh(put);
  const { renewing, renew } = useRenewal(save);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    renew();
    const timer = setInterval(renew, RENEW_EVERY_MS);
    return () => clearInterval(timer);
  }, [renew]);
  const take = useCallback(
    async (activating: Promise<LicenceView>) => {
      const refused = await save(activating);
      // A key that is due or has ended may have been paid for since; Rust checks.
      if (refused === undefined) renew();
      return refused;
    },
    [save, renew],
  );
  const activate = useCallback((key: string) => take(activateLicence(key)), [take]);
  const fromLink = useCallback((id: number) => take(activateLink(id)), [take]);
  const remove = useCallback(() => save(removeLicence()), [save]);
  // The browser coming up is the answer; if it does not, pressing again is all there is to do.
  const open = useCallback((page: PlanPage) => void openPlanPage(page).catch(() => undefined), []);
  const dismiss = () => setDismissed(true);
  return { licence: value, renewing, dismissed, activate, activateLink: fromLink, remove, open, dismiss, refresh, refreshing, stale };
}
