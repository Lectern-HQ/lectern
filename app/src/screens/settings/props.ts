import type { BrowserChoice, GeneralSettings } from "../../api/tauri";
import type { Licence } from "../../hooks/useLicence";
import type { Updates } from "../../hooks/useUpdate";
import type { LanguageCode } from "../../job/languages";

/** The Settings tabs. Word lists come with #18. */
export type SettingsTab = "general" | "browser" | "licence" | "privacy";

/** What the Settings screen and its General tab are given: Rust's settings, and the calls that change them. */
export interface SettingsProps {
  /** The installed browsers and the chosen one, as Rust has them; null outside the app. */
  choice: BrowserChoice | null;
  /** Asks Rust to save `id` as the chosen browser. */
  onChooseBrowser: (id: string) => void;
  /** The default language and output folder, as Rust has them; null if they could not be read. */
  general: GeneralSettings | null;
  /** Asks Rust to save `code` as the default transcript language. */
  onChooseLanguage: (code: LanguageCode) => void;
  /** Has Rust ask for a folder for transcripts; resolves to Rust's reason if refused. */
  onChooseFolder: () => Promise<string | undefined>;
  /** Asks Rust to save whether the downloaded recording is kept. */
  onKeepMedia: (keep: boolean) => void;
  /** Asks Rust to save whether a dropped cookies.txt is deleted after use. */
  onDeleteDropped: (remove: boolean) => void;
  /** The app's updates, checked again from the General tab. */
  updates: Updates;
  /** The speech model's size in bytes, once Rust has said. */
  modelBytes?: number;
  /** The licence and its calls, for the Licence tab. */
  licence: Licence;
  /** Shows the Plans screen. */
  onSeePlans: () => void;
  /** The tab shown first: General, unless the user came to change the browser or enter a key. */
  initialTab?: SettingsTab;
}
