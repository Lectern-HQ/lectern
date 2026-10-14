/** The transcript languages offered, in the order of the picker. English is the default. */
export const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "it", label: "Italian" },
  { code: "auto", label: "Detect automatically" },
] as const;

/** The code of an offered language, as the Rust side expects it. */
export type LanguageCode = (typeof LANGUAGES)[number]["code"];

/** The language selected when the app opens. */
export const DEFAULT_LANGUAGE: LanguageCode = "en";
