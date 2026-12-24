import { useCallback, useRef, useState } from "react";

import { freeMac, licenceMacs, type MacsView } from "../api/tauri";

/** The computers the saved key is active on, and ways to ask for them or remove one. */
export interface Computers {
  /** The computers as Rust sent them last; `undefined` before its first answer. */
  computers: MacsView | undefined;
  /** Rust's words when the last question failed; null otherwise. */
  error: string | null;
  /** Whether Rust is asking the licence service right now. */
  busy: boolean;
  /** Has Rust ask the licence service, which sends it the key. */
  show: () => void;
  /** Has Rust remove the computer `machineId`, after the user confirmed; resolves once answered. */
  remove: (machineId: string) => Promise<void>;
}

/** The key's computers. Asking sends the key, so nothing is asked until `show`. One question at
 *  a time, since the licence service limits how often it is asked. */
export function useComputers(): Computers {
  const [computers, setComputers] = useState<MacsView>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const asking = useRef(false);
  const ask = useCallback(async (call: () => Promise<MacsView>) => {
    if (asking.current) return;
    asking.current = true;
    setBusy(true);
    setError(null);
    await call().then(setComputers, (reason: unknown) => setError(String(reason)));
    asking.current = false;
    setBusy(false);
  }, []);
  const show = useCallback(() => void ask(licenceMacs), [ask]);
  const remove = useCallback((machineId: string) => ask(() => freeMac(machineId)), [ask]);
  return { computers, error, busy, show, remove };
}
