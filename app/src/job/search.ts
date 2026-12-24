/** Finding a word in a text, for the transcript's search and the list's, in any case and with or
 *  without its accents. Plain functions. */

/** The characters with a meaning of their own in a regular expression. */
const SPECIAL = /[\\^$.*+?()[\]{}|/]/g;

/** Accents stored as characters of their own, after the letter they belong to. */
const ACCENTS = "[\\u0300-\\u036f]*";

/** A letter with such accents. */
const ACCENTED = /(\p{L})[\u0300-\u036f]+/gu;

/** `text` with no accent on its letters; a sign such as `≠` stays as it is. */
function bare(text: string): string {
  return text.normalize("NFD").replace(ACCENTED, "$1").normalize("NFC");
}

/** Each letter that can have an accent, with every form that has one: `e` with `èéêë` and more.
 *  They are all before U+2000: Latin, Greek and Cyrillic. */
const FORMS: ReadonlyMap<string, string> = Array.from({ length: 0x2000 - 0xc0 }, (_, i) =>
  String.fromCharCode(0xc0 + i),
).reduce((forms, letter) => {
  const base = bare(letter);
  return base === letter ? forms : forms.set(base, (forms.get(base) ?? "") + letter);
}, new Map<string, string>());

/** What finds `query` in a text as it is written, so a match has the text's own letters. */
function patternOf(query: string): string {
  const letters = [...bare(query.trim())].map((letter) => {
    const forms = FORMS.get(letter);
    return (forms ? `[${letter}${forms}]` : letter.replace(SPECIAL, "\\$&")) + ACCENTS;
  });
  return letters.join("");
}

/** `text` cut at each match of `query`: what is between the matches at the even places, the
 *  matches at the odd ones. Without a query, the whole text. */
export function splitMatches(text: string, query: string): string[] {
  const wanted = patternOf(query);
  return wanted ? text.split(new RegExp(`(${wanted})`, "iu")) : [text];
}

/** Whether `text` holds `query`; an empty search matches everything. */
export function matches(text: string, query: string): boolean {
  return !query.trim() || countMatches(text, query) > 0;
}

/** How many times `query` appears in `text`. */
export function countMatches(text: string, query: string): number {
  return (splitMatches(text, query).length - 1) / 2;
}
