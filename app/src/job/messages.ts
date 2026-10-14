/** Turns an error from the Rust side into a sentence for the user. */
export function sentence(error: unknown): string {
  const text = typeof error === "string" ? error : error instanceof Error ? error.message : "";
  if (!text) return "Something went wrong.";
  const capitalised = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?]$/.test(capitalised) ? capitalised : `${capitalised}.`;
}
