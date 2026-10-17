/** Finding a word in the transcript for the reading view's search. Plain functions. */

/** A piece of a paragraph: plain text, or a match with its number from the top, from 0. */
export interface Piece {
  /** The text of this piece. */
  readonly text: string;
  /** The match's number, for matches only. */
  readonly match?: number;
}

/** `text` cut at each case-insensitive match of `query`, the matches numbered from `first`. */
export function splitMatches(text: string, query: string, first = 0): Piece[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return [{ text }];
  const lower = text.toLowerCase();
  const pieces: Piece[] = [];
  let from = 0;
  let at = lower.indexOf(wanted);
  while (at >= 0) {
    if (at > from) pieces.push({ text: text.slice(from, at) });
    pieces.push({
      text: text.slice(at, at + wanted.length),
      match: first + pieces.filter((p) => p.match !== undefined).length,
    });
    from = at + wanted.length;
    at = lower.indexOf(wanted, from);
  }
  if (from < text.length) pieces.push({ text: text.slice(from) });
  return pieces;
}

/** Whether `text` holds `query`, case-insensitive; an empty search matches everything. */
export function matches(text: string, query: string): boolean {
  return !query.trim() || countMatches(text, query) > 0;
}

/** How many times `query` appears in `text`, case-insensitive. */
export function countMatches(text: string, query: string): number {
  return splitMatches(text, query).filter((p) => p.match !== undefined).length;
}
