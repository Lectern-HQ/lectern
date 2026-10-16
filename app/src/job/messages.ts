/**
 * Phrases said in more than one place, written once. A failure's text in
 * `app/shared/failures.json` names one as `{field}`.
 */
export const PHRASES: Readonly<Record<string, string>> = {
  /** What turning on Full Disk Access allows, said plainly wherever Lectern asks for it. */
  fullDiskAccess: "Full Disk Access, which lets an app read all your files, Mail and Messages included",
};

/** Turns words from the Rust side into a sentence for the user. */
export function sentence(text: string): string {
  if (!text) return "Something went wrong.";
  const capitalised = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(capitalised) ? capitalised : `${capitalised}.`;
}
