import { useId, type ReactNode } from "react";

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
        {note && <div className="setting-note">{note}</div>}
      </div>
      {children}
    </div>
  );
}

/** Props of {@link SettingGroup}. */
interface GroupProps {
  /** The group's title, also its name for screen readers. */
  title: string;
  /** Its `SettingRow`s. */
  children: ReactNode;
}

/** A titled group of settings. */
export function SettingGroup({ title, children }: GroupProps) {
  const id = useId();
  return (
    <section className="setting-group" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}
