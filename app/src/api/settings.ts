/** The calls for the settings of Settings' Lectures group. */

import { invoke } from "@tauri-apps/api/core";

import type { LanguageCode } from "../job/languages";

/** The settings that Settings' Lectures group shows. */
export interface GeneralSettings {
  /** The default transcript language, or null if the user never chose one. */
  language: LanguageCode | null;
  /** Where transcripts are saved, as the user knows it (`~/Documents/...`). */
  outputFolder: string;
  /** Whether the downloaded recording is kept next to the transcript. */
  keepMedia: boolean;
}

/** The default transcript language and the output folder. No dialog. */
export function generalSettings(): Promise<GeneralSettings> {
  return invoke<GeneralSettings>("general_settings");
}

/** Saves `code` as the default transcript language, and returns the settings as Rust now has them. */
export function chooseLanguage(code: LanguageCode): Promise<GeneralSettings> {
  return invoke<GeneralSettings>("choose_language", { code });
}

/** Saves whether the downloaded recording is kept, and returns the settings as Rust now has them. */
export function chooseKeepMedia(keep: boolean): Promise<GeneralSettings> {
  return invoke<GeneralSettings>("choose_keep_media", { keep });
}

/**
 * Has Rust ask the user for a folder for transcripts with the system's dialog, and save it
 * if Lectern can write there. Returns the settings as Rust now has them; rejects with the
 * reason a folder was refused.
 */
export function chooseOutputFolder(): Promise<GeneralSettings> {
  return invoke<GeneralSettings>("choose_output_folder");
}
