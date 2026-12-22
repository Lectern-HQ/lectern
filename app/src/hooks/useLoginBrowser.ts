import { useCallback } from "react";

import { browserLogin, chooseBrowser, useBrowserLogin as saveBrowserLogin, type BrowserLogin } from "../api/tauri";
import { useSaved } from "./useSaved";

/** The one thing `useLoginBrowser` loads; any stable value works as the key. */
const BROWSER_LOGIN = "browserLogin";

/** Whether Lectern reads a browser's login, which browser, and ways to change both. */
export interface LoginBrowser {
  /** The setting as Rust has it; `undefined` while loading, `null` when it could not be loaded. */
  login: BrowserLogin | null | undefined;
  /** Saves whether a browser's login is read. Resolves to Rust's reason if it was not saved. */
  turn: (on: boolean) => Promise<string | undefined>;
  /** Saves `id` as the browser to read. Resolves to Rust's reason if it was not saved. */
  choose: (id: string) => Promise<string | undefined>;
}

/** The setting that has Lectern read a browser's login. Rust looks at no browser while it is off. */
export function useLoginBrowser(): LoginBrowser {
  const { value, save } = useSaved(BROWSER_LOGIN, browserLogin);
  const turn = useCallback((on: boolean) => save(saveBrowserLogin(on)), [save]);
  // Rust answers a choice with every installed browser, so the readable ones are asked for again.
  const choose = useCallback((id: string) => save(chooseBrowser(id).then(browserLogin)), [save]);
  return { login: value, turn, choose };
}
