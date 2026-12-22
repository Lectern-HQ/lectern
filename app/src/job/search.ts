/** Finding a word in a text, for the transcript's search and the list's. Plain functions. */

/** The characters with a meaning of their own in a regular expression. */
const SPECIAL = /[\\^$.*+?()[\]{}|/]/g;

/** `text` cut at each match of `query`, in any case: what is between the matches at the even
 *  places, the matches at the odd ones. Without a query, the whole text. */
export function splitMatches(text: string, query: string): string[] {
  const wanted = query.trim().replace(SPECIAL, "\\$&");
  return wanted ? text.split(new RegExp(`(${wanted})`, "iu")) : [text];
}

/** Whether `text` holds `query`, in any case; an empty search matches everything. */
export function matches(text: string, query: string): boolean {
  return !query.trim() || countMatches(text, query) > 0;
}

/** How many times `query` appears in `text`, in any case. */
export function countMatches(text: string, query: string): number {
  return (splitMatches(text, query).length - 1) / 2;
}
