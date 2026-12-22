import { useCallback } from "react";

import { browsers, chooseBrowser, type BrowserChoice } from "../api/tauri";
import { useSaved } from "./useSaved";

/** The one thing `useBrowsers` loads; any stable value works as the key. */
const BROWSERS = "browsers";

/** The browser choice, and a way to save a new one. */
export interface Browsers {
  /** The choice and the list; `undefined` while loading, `null` outside the app. */
  choice: BrowserChoice | null | undefined;
  /**
   * Saves `id` as the chosen browser. A failed save is not shown: the job then uses the
   * browser that is logged in, as it does with no choice.
   */
  choose: (id: string) => Promise<void>;
}

/** The installed browsers and the user's choice among them, once `ready`: before, no browser is
 *  looked at. */
export function useBrowsers(ready: boolean): Browsers {
  const { value, save } = useSaved(ready ? BROWSERS : undefined, browsers);
  const choose = useCallback((id: string) => save(chooseBrowser(id)).then(() => undefined), [save]);
  return { choice: value, choose };
}
