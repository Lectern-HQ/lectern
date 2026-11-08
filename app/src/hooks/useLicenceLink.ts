import { useCallback, useState } from "react";

import { cancelLink, watchLicenceLinks, type LinkKey } from "../api/tauri";
import type { Licence } from "./useLicence";
import { useWatch } from "./useWatch";

/** What came of activating a key from a link: active, or Rust's words why not. */
export type LinkOutcome = { kind: "activated"; key: LinkKey } | { kind: "refused"; words: string };

/** A key a `lectern://` link opened, the question about it, and what came of the answer. */
export interface LicenceLink {
  /** The key the question is about, while it shows. */
  asking: LinkKey | undefined;
  /** What came of the last Activate, until it is dismissed. */
  outcome: LinkOutcome | undefined;
  /** Has Rust activate the key asked about. */
  activate: () => void;
  /** Has Rust drop the key asked about. */
  cancel: () => void;
  /** Closes what came of the last Activate. */
  dismiss: () => void;
}

/**
 * Listens, once, for keys a `lectern://` link opened. Rust checks each key and holds a link
 * that arrives during a job until it ends; a newer link replaces the question. Activate goes
 * through `licence`, as a pasted key does, and `onActivated` runs once the key is active.
 */
export function useLicenceLink(licence: Licence, onActivated: () => void): LicenceLink {
  const [asking, setAsking] = useState<LinkKey>();
  const [outcome, setOutcome] = useState<LinkOutcome>();
  useWatch(() => watchLicenceLinks(setAsking));
  const { activateLink } = licence;
  const activate = useCallback(() => {
    if (!asking) return;
    setAsking(undefined);
    setOutcome(undefined);
    void activateLink(asking.id).then((refused) => {
      setOutcome(refused === undefined ? { kind: "activated", key: asking } : { kind: "refused", words: refused });
      if (refused === undefined) onActivated();
    });
  }, [asking, activateLink, onActivated]);
  const cancel = useCallback(() => {
    if (asking) void cancelLink(asking.id).catch(() => undefined);
    setAsking(undefined);
  }, [asking]);
  const dismiss = useCallback(() => setOutcome(undefined), []);
  return { asking, outcome, activate, cancel, dismiss };
}
