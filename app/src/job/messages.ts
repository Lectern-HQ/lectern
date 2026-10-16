import config from "../../src-tauri/tauri.conf.json";
import words from "../../shared/words.json";

/** The app's name, from `productName` in tauri.conf.json: the one place it is written. */
export const APP_NAME: string = config.productName;

/**
 * Phrases said in more than one place, from `app/shared/words.json`, which the Rust side
 * also reads, and the app's name as `app`. A failure's text in `app/shared/failures.json`
 * names one as `{field}`.
 */
export const PHRASES: Readonly<Record<string, string>> = { ...words, app: APP_NAME };

/** The line for a skipped break of `minutes`, as the saved `.txt` also says it. */
export function breakSkipped(minutes: number): string {
  return words.breakSkipped.replace("{minutes}", String(minutes));
}

/** Turns words from the Rust side into a sentence for the user. */
export function sentence(text: string): string {
  if (!text) return "Something went wrong.";
  const capitalised = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(capitalised) ? capitalised : `${capitalised}.`;
}
