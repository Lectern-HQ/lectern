import type { CSSProperties } from "react";

import { percentOf } from "../job/units";
import { progressProps } from "./progressProps";

/** Props of {@link HighlightTitle}. */
interface Props {
  /** The words, for example the lecture's title. */
  title: string;
  /** How much is done, from 0 to 1: that much of the words is on yellow. */
  share: number;
  /** The smaller one, for the title of a `Notice`: words alone, not the page's heading. */
  small?: boolean;
}

/** A title that fills with yellow as the work it names goes on, read by screen readers as a
 *  progress bar with the title as its name. It is the page's heading, unless `small`. */
export function HighlightTitle({ title, share, small = false }: Props) {
  const done = { "--done": `${percentOf(share)}%` } as CSSProperties;
  const words = (
    <span className={small ? "hl hl-small" : "hl"} style={done} {...progressProps(share, title)}>
      {title}
    </span>
  );
  if (small) return words;
  // Named here too: from its content alone, a heading is named by the bar's number.
  return (
    <h1 className="page-title" aria-label={title}>
      {words}
    </h1>
  );
}
