import { useCallback, useEffect, useRef, useState } from "react";

import { freeMac, licenceMacs, type MacsView } from "../api/tauri";

/** The Macs the saved key is active on, and ways to ask again or free one. */
export interface Macs {
  /** The Macs as Rust sent them last; `undefined` before its first answer. */
  macs: MacsView | undefined;
  /** Rust's words when the last load or free failed; null otherwise. */
  error: string | null;
  /** Whether Rust is asking the licence service right now. */
  busy: boolean;
  /** Has Rust ask the licence service again. */
  refresh: () => void;
  /** Has Rust free the Mac `machineId`, after the user confirmed. */
  free: (machineId: string) => void;
}

/** The key's Macs: asked from Rust once when shown, then on Refresh and after a free. One
 *  question at a time, since the licence service limits how often it is asked. */
export function useMacs(): Macs {
  const [macs, setMacs] = useState<MacsView>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const asking = useRef(false);
  const ask = useCallback((call: () => Promise<MacsView>) => {
    if (asking.current) return;
    asking.current = true;
    setBusy(true);
    setError(null);
    call()
      .then(setMacs, (reason: unknown) => setError(String(reason)))
      .finally(() => {
        asking.current = false;
        setBusy(false);
      });
  }, []);
  useEffect(() => ask(licenceMacs), [ask]);
  const refresh = useCallback(() => ask(licenceMacs), [ask]);
  const free = useCallback((machineId: string) => ask(() => freeMac(machineId)), [ask]);
  return { macs, error, busy, refresh, free };
}
