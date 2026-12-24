import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";

/** Props of {@link SettingRow}. */
interface RowProps {
  /** What the row sets or shows. */
  label: ReactNode;
  /** The line under the label. */
  note?: ReactNode;
  /** Its control at the right: a `Switch`, a `Select` or `Button`s. */
  children?: ReactNode;
}

/** One line of Settings: what it is, a note, and its control at the right. */
export function SettingRow({ label, note, children }: RowProps) {
  return (
    <div className="setting-row">
      <div className="setting-text">
        <div className="setting-label">{label}</div>
        {note && <span className="setting-note">{note}</span>}
      </div>
      {children}
    </div>
  );
}

/** A row's note when something went wrong, which screen readers say at once. */
export function BadNote({ children }: { children: ReactNode }) {
  return (
    <span className="setting-bad" role="alert">
      {children}
    </span>
  );
}

/** Props of {@link SettingGroup}. */
interface GroupProps {
  /** The group's title, also its name for screen readers. */
  title: string;
  /** The title's element, for a caller that moves the focus to it. */
  titleRef?: RefObject<HTMLHeadingElement | null>;
  /** Whether the page opened to show this group: it scrolls into view and its title takes the focus. */
  arrive?: boolean;
  /** Its `SettingRow`s. */
  children: ReactNode;
}

/** A titled group of settings. */
export function SettingGroup({ title, titleRef, arrive = false, children }: GroupProps) {
  const id = useId();
  const own = useRef<HTMLHeadingElement>(null);
  const heading = titleRef ?? own;
  useEffect(() => {
    if (!arrive) return;
    heading.current?.focus({ preventScroll: true });
    // jsdom has no scrollIntoView.
    heading.current?.scrollIntoView?.({ block: "start" });
  }, [arrive, heading]);
  return (
    <section className="setting-group" aria-labelledby={id}>
      <h2 id={id} ref={heading} tabIndex={-1}>
        {title}
      </h2>
      {children}
    </section>
  );
}
