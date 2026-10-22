import { useCallback } from "react";

import {
  chooseDeleteDropped,
  chooseKeepMedia,
  chooseLanguage,
  chooseOutputFolder,
  generalSettings,
  type GeneralSettings,
} from "../api/tauri";
import type { LanguageCode } from "../job/languages";
import { useSaved } from "./useSaved";

/** The one thing `useGeneralSettings` loads; any stable value works as the key. */
const GENERAL = "general";

/** The General settings, and ways to change them. */
export interface General {
  /** The settings; `undefined` while loading, `null` when they could not be loaded. */
  general: GeneralSettings | null | undefined;
  /** Saves `code` as the default transcript language. A failed save keeps the old one. */
  chooseLanguage: (code: LanguageCode) => Promise<void>;
  /**
   * Has Rust ask the user for a folder for transcripts. Resolves to Rust's reason if it
   * refused the folder, else to nothing.
   */
  chooseOutputFolder: () => Promise<string | undefined>;
  /** Saves whether the downloaded recording is kept. A failed save keeps the old setting. */
  chooseKeepMedia: (keep: boolean) => Promise<void>;
  /** Saves whether a dropped cookies.txt is deleted after use. */
  chooseDeleteDropped: (remove: boolean) => Promise<void>;
}

/** The default transcript language and the output folder. */
export function useGeneralSettings(): General {
  const { value, save } = useSaved(GENERAL, generalSettings);
  const language = useCallback((code: LanguageCode) => save(chooseLanguage(code)).then(() => undefined), [save]);
  const folder = useCallback(() => save(chooseOutputFolder()), [save]);
  const keep = useCallback((on: boolean) => save(chooseKeepMedia(on)).then(() => undefined), [save]);
  const deleteDropped = useCallback(
    (remove: boolean) => save(chooseDeleteDropped(remove)).then(() => undefined),
    [save],
  );
  return {
    general: value,
    chooseLanguage: language,
    chooseOutputFolder: folder,
    chooseKeepMedia: keep,
    chooseDeleteDropped: deleteDropped,
  };
}
