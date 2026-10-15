/** Turns words from the Rust side into a sentence for the user. */
export function sentence(text: string): string {
  if (!text) return "Something went wrong.";
  const capitalised = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(capitalised) ? capitalised : `${capitalised}.`;
}
