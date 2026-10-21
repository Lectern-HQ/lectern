/**
 * The transcript languages offered, from `app/shared/languages.json`, the list the Rust
 * side also checks a job's language against.
 */

import shared from "../../shared/languages.json";

/** A language's code, as the Rust side expects it, for example `fr`. */
export type LanguageCode = string;

/** One offered language. */
export interface Language {
  /** The code sent to the Rust side; `auto` lets the transcriber detect the language. */
  readonly code: LanguageCode;
  /** The name shown in the picker. */
  readonly label: string;
}

/** The offered languages, in the order of the picker. */
export const LANGUAGES: readonly Language[] = shared.languages;

/** The name shown for a language code, or the code itself if it is not offered. */
export function languageName(code: LanguageCode): string {
  return LANGUAGES.find((l) => l.code === code)?.label ?? code;
}

/** The names of the languages the speech model is offered for, without automatic detection. */
export function modelLanguages(): string[] {
  return LANGUAGES.filter((l) => l.code !== "auto").map((l) => l.label);
}

/** The language selected when the app opens. */
export const DEFAULT_LANGUAGE: LanguageCode = shared.default;
