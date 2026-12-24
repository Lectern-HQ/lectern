import type { ReactNode } from "react";

import { ProgressBar } from "./ProgressBar";

/** Props of {@link StatusTop}. */
interface Props {
  /** The lecture's link above the title, as `shownLink` gives it. */
  link?: string;
  /** The page's heading: the lecture's title, or what went wrong. */
  title: string;
  /** While the work goes on, how much is done, from 0 to 1, for the bar under the title. */
  share?: number;
  /** The bold line under the title or its bar, such as the step and the time left. */
  strong?: ReactNode;
  /** The explanation. */
  children?: ReactNode;
  /** The bold line under the explanation: what to choose next. */
  advice?: ReactNode;
  /** Its `Button`s, the main one first. */
  actions?: ReactNode;
  /** What did not work besides, each a red line. */
  problems?: readonly string[];
  /** Whether it is a problem, which screen readers say at once. */
  alert?: boolean;
  /** Whether it is under another top, so its title is no longer the page's. */
  under?: boolean;
}

/** The top of the home page while it is about one lecture: its link, the title, what goes on or
 *  went wrong, and what to do. */
export function StatusTop({ link, title, share, strong, children, advice, actions, problems = [], alert, under }: Props) {
  const Title = under ? "h2" : "h1";
  return (
    <section className="status-top" role={alert ? "alert" : undefined}>
      {link && (
        <p className="status-link" title={link}>
          {link}
        </p>
      )}
      <Title className="page-title" title={title}>
        {title}
      </Title>
      {share !== undefined && <ProgressBar share={share} label={title} />}
      {strong && <p className="status-strong">{strong}</p>}
      {children && <p>{children}</p>}
      {advice && <p className="status-strong">{advice}</p>}
      {problems.map((problem) => (
        <p className="status-problem" role="alert" key={problem}>
          {problem}
        </p>
      ))}
      {actions && <div className="actions">{actions}</div>}
    </section>
  );
}
