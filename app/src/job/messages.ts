import config from "../../src-tauri/tauri.conf.json";
import words from "../../shared/words.json";

/** The app's name, from `productName` in tauri.conf.json: the one place it is written. */
export const APP_NAME: string = config.productName;

/** The app's version, from `version` in tauri.conf.json, which Tauri builds the app as. Read
 *  here rather than asked of Tauri, since the window has no permission beyond its own commands. */
export const APP_VERSION: string = config.version;

/**
 * Phrases said in more than one place, from `app/shared/words.json`, which the Rust side
 * also reads, and the app's name as `app`. A failure's text in `app/shared/failures.json`
 * names one as `{field}`.
 */
export const PHRASES: Readonly<Record<string, string>> = { ...words, app: APP_NAME };

/** Any `{field}` in a text. */
const FIELD = /\{(\w+)\}/g;

/** `template` with each `{field}` replaced by `value(field)`: the one way texts are filled. */
export function fill(template: string, value: (field: string) => string): string {
  return template.replace(FIELD, (_, field: string) => value(field));
}

/** The names of the `{fields}` in `template`, in order. */
export function fieldsOf(template: string): string[] {
  return [...template.matchAll(FIELD)].map(([, field]) => field);
}

/** The shared phrase `name`, with its `{fields}` from `fields`, then from the other phrases. */
export function phrase(name: string, fields: Readonly<Record<string, string | number>> = {}): string {
  return fill(PHRASES[name] ?? "", (field) => String(fields[field] ?? PHRASES[field] ?? ""));
}

/** The line for a skipped break of `minutes`, as the saved `.txt` also says it. */
export function breakSkipped(minutes: number): string {
  return phrase("breakSkipped", { minutes });
}

/** Turns words from the Rust side (a text, or the reason a call was refused) into a sentence for the user. */
export function sentence(words: unknown): string {
  const text = words == null ? "" : String(words);
  if (!text) return "Something went wrong.";
  const capitalised = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(capitalised) ? capitalised : `${capitalised}.`;
}
