import { browsers, chooseBrowser, type BrowserChoice } from "../api/tauri";
import { useLoaded } from "./useLoaded";

/** The one thing `useBrowsers` loads; any stable value works as the key. */
const BROWSERS = "browsers";

/** The browser choice as loaded at start, and a way to save a new one. */
export interface Browsers {
  /** The saved choice and the list; `undefined` while loading, `null` outside the app. */
  choice: BrowserChoice | null | undefined;
  /** Saves `id` as the chosen browser. */
  choose: (id: string) => Promise<void>;
}

/**
 * Saves the choice. A failed save is not shown: the job then uses the browser that is
 * logged in, as it does with no choice, and the first run asks again next time.
 */
function choose(id: string): Promise<void> {
  return chooseBrowser(id).catch(() => undefined);
}

/** The installed browsers and the user's choice among them, for the first run. */
export function useBrowsers(): Browsers {
  return { choice: useLoaded(BROWSERS, browsers), choose };
}
