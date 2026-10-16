import { chooseLanguage, generalSettings, type GeneralSettings } from "../api/tauri";
import type { LanguageCode } from "../job/languages";
import { useSaved } from "./useSaved";

/** The one thing `useGeneralSettings` loads; any stable value works as the key. */
const GENERAL = "general";

/** The General settings, and a way to save a new default language. */
export interface General {
  /** The settings; `undefined` while loading, `null` when they could not be loaded. */
  general: GeneralSettings | null | undefined;
  /** Saves `code` as the default transcript language. A failed save keeps the old one. */
  chooseLanguage: (code: LanguageCode) => Promise<void>;
}

/** The default transcript language and the output folder. */
export function useGeneralSettings(): General {
  const { value, change } = useSaved(GENERAL, generalSettings, chooseLanguage);
  return { general: value, chooseLanguage: change };
}
