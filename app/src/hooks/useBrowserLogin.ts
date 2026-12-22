import { browserLogin, useBrowserLogin as saveBrowserLogin } from "../api/tauri";
import { useSaved } from "./useSaved";

/** Whether the app reads a browser's login, as the home page asks about it. */
export interface BrowserLoginChoice {
  /** Whether to say, after an update, that the app no longer reads the user's browser. */
  noticeDue: boolean;
  /** Has Rust save whether to read a browser's login, which also answers the notice. Resolves
   *  to Rust's reason if it could not. */
  choose: (on: boolean) => Promise<string | undefined>;
}

/** The setting from Rust. While it loads, or if it could not be, no notice is due. */
export function useBrowserLogin(): BrowserLoginChoice {
  const { value, save } = useSaved("browser login", browserLogin);
  return { noticeDue: value?.noticeDue === true, choose: (on) => save(saveBrowserLogin(on)) };
}
