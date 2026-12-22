import type { ReactNode } from "react";

import { HighlightTitle } from "./HighlightTitle";

/** Props of {@link StatusTop}. */
interface Props {
  /** The lecture's link above the title, as `shownLink` gives it. */
  link?: string;
  /** The page's heading: the lecture's title, or what went wrong. */
  title: string;
  /** While the work goes on, how much is done, from 0 to 1: that much of the title is yellow. */
  share?: number;
  /** The bold line under the title, such as the step and the time left. */
  strong?: ReactNode;
  /** The explanation. */
  children?: ReactNode;
  /** The bold line under the explanation: what to choose next. */
  advice?: ReactNode;
  /** Its `Button`s, the main one first. */
  actions?: ReactNode;
  /** Whether it is a problem, which screen readers say at once. */
  alert?: boolean;
}

/** The top of the home page while it is about one lecture: its link, the title, what goes on or
 *  went wrong, and what to do. */
export function StatusTop({ link, title, share, strong, children, advice, actions, alert }: Props) {
  return (
    <section className="status-top" role={alert ? "alert" : undefined}>
      {link && <p className="status-link">{link}</p>}
      {share === undefined ? <h1 className="page-title">{title}</h1> : <HighlightTitle title={title} share={share} />}
      {strong && <p className="status-strong">{strong}</p>}
      {children && <p>{children}</p>}
      {advice && <p className="status-strong">{advice}</p>}
      {actions && <div className="actions">{actions}</div>}
    </section>
  );
}
