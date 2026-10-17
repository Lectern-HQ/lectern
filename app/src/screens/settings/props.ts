import type { BrowserChoice, GeneralSettings } from "../../api/tauri";
import type { LanguageCode } from "../../job/languages";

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
  /** Whether the app checks for updates, for the Privacy tab. */
  updatesOn?: boolean;
}
