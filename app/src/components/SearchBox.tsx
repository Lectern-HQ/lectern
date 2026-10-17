import type { KeyboardEvent, ReactNode } from "react";

import { Icon } from "./Icons";

/** Props of {@link SearchBox}. */
interface Props {
  /** The placeholder, also the field's accessible name, for example "Search transcripts". */
  label: string;
  /** The search. */
  query: string;
  /** Called with the new search as the user types. */
  onQuery: (query: string) => void;
  /** The field's layout class. */
  className: string;
  /** Called for each key pressed in the field. */
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  /** Shown after the input, such as a match count. */
  children?: ReactNode;
}

/** A search field from the design canvas: the magnifier, then the input. */
export function SearchBox({ label, query, onQuery, className, onKeyDown, children }: Props) {
  return (
    <label className={`field ${className}`}>
      <Icon name="search" small />
      <input
        className="bare"
        type="search"
        placeholder={label}
        aria-label={label}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {children}
    </label>
  );
}
