import { useEffect, useRef, useState, type RefObject } from "react";

import type { Passage } from "../api/tauri";
import { findKey, type FindKey } from "../job/platform";
import { countMatches } from "../job/search";

/** What was searched and where the user is in it: one value, so the text never shows a new
 *  search with an old place. */
export interface Found {
  /** The search, or empty for none. */
  query: string;
  /** The current match's number from the top, from 0. */
  current: number;
  /** How many matches each passage has, in order. */
  counts: readonly number[];
}

/** The search in one transcript, and the ways to use it. */
export interface TranscriptSearch {
  /** Whether the field shows, not its button. */
  isOpen: boolean;
  /** Whether it was open before, so the focus goes back to its button. */
  wasOpen: boolean;
  /** What was searched. */
  found: Found;
  /** How many matches there are. */
  total: number;
  /** The field's input. */
  input: RefObject<HTMLInputElement | null>;
  /** Shows the field, or goes back to it with its text selected. */
  open: () => void;
  /** Hides the field and forgets the search. */
  close: () => void;
  /** Searches as the user types, from the first match. */
  search: (query: string) => void;
  /** Goes to the next match (1) or the one before (-1), round at the ends. */
  step: (by: number) => void;
}

/** No search. */
const NOTHING: Found = { query: "", current: 0, counts: [] };

/** The matches of `query` in `passages`, at the first one. */
function find(passages: readonly Passage[], query: string): Found {
  return { query, current: 0, counts: passages.map((p) => (p.kind === "paragraph" ? countMatches(p.text, query) : 0)) };
}

/** How many matches `counts` add up to. */
const sum = (counts: readonly number[]) => counts.reduce((all, count) => all + count, 0);

/** `found`, `by` matches further, round at the ends. */
function stepped(found: Found, by: number): Found {
  const total = sum(found.counts);
  return total ? { ...found, current: (found.current + by + total) % total } : found;
}

/** The search in `passages`, with the system's keys for it (see {@link findKey}). */
export function useTranscriptSearch(passages: readonly Passage[]): TranscriptSearch {
  const [found, setFound] = useState(NOTHING);
  const [shown, setShown] = useState({ isOpen: false, wasOpen: false });
  const input = useRef<HTMLInputElement>(null);
  const step = (by: number) => setFound((now) => stepped(now, by));
  const open = () => {
    setShown({ isOpen: true, wasOpen: true });
    input.current?.focus();
    input.current?.select();
  };
  useFindKeys((key) => (key === "open" || !shown.isOpen ? open() : step(key === "next" ? 1 : -1)));
  return {
    ...shown,
    found,
    total: sum(found.counts),
    input,
    open,
    step,
    close: () => {
      setShown((now) => ({ ...now, isOpen: false }));
      setFound(NOTHING);
    },
    search: (query) => setFound(find(passages, query)),
  };
}

/** Calls `onKey` for each of the system's search keys, instead of what the web view does with
 *  it; not while a question is open over the page. */
function useFindKeys(onKey: (key: FindKey) => void) {
  const latest = useRef(onKey);
  useEffect(() => {
    latest.current = onKey;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = findKey(event);
      if (!key) return;
      event.preventDefault();
      if (!document.querySelector('[aria-modal="true"]')) latest.current(key);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
}
