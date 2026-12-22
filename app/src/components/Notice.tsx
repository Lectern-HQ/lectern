import type { ReactNode } from "react";

/** Props of {@link Notice}. */
interface Props {
  /** The first line, in bold; a small `HighlightTitle` while something it names goes on. */
  title: ReactNode;
  /** The explanation under the title. */
  children?: ReactNode;
  /** Its `Button`s, the main one first. */
  actions?: ReactNode;
  /** Whether it is a problem, which screen readers say at once; else it is a status. */
  alert?: boolean;
}

/** A message in the page, in a grey box. */
export function Notice({ title, children, actions, alert = false }: Props) {
  return (
    <section className="notice" role={alert ? "alert" : "status"}>
      <div className="notice-title">{title}</div>
      {children && <div className="notice-text">{children}</div>}
      {actions && <div className="actions">{actions}</div>}
    </section>
  );
}
