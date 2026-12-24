import { useState } from "react";

import type { LanguageCode } from "../job/languages";

/** The lecture the user is about to transcribe, before the list has it. */
interface NextLecture {
  /** The text in the link field. */
  link: string;
  /** Whether the user ticked that the teacher allows downloading this link's recording. */
  allowed: boolean;
  /** The language picked for it, if any. */
  language?: LanguageCode;
}

/** What the user has typed on the home page, kept while other pages show. */
export interface Draft extends NextLecture {
  /** Changes the link, and takes the tick away: it was given for the link before. */
  setLink: (link: string) => void;
  /** Ticks or unticks that the teacher allows downloading. */
  setAllowed: (allowed: boolean) => void;
  /** Picks the language. */
  setLanguage: (language: LanguageCode) => void;
  /** Forgets the lecture once the list has it, unless its link was changed from `link` since. */
  clear: (link: string) => void;
  /** What is searched in the list of lectures; undefined while the search is closed. */
  query?: string;
  /** Changes the search, or closes it. */
  setQuery: (query: string | undefined) => void;
}

/** No lecture yet. */
const EMPTY: NextLecture = { link: "", allowed: false };

/** The home page's link, tick, language and search, which outlive a visit to another page. */
export function useDraft(): Draft {
  const [next, setNext] = useState(EMPTY);
  const [query, setQuery] = useState<string>();
  return {
    ...next,
    setLink: (link) => setNext((now) => ({ ...now, link, allowed: false })),
    setAllowed: (allowed) => setNext((now) => ({ ...now, allowed })),
    setLanguage: (language) => setNext((now) => ({ ...now, language })),
    clear: (link) => setNext((now) => (now.link === link ? EMPTY : now)),
    query,
    setQuery,
  };
}
