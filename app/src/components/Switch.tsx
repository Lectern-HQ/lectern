/** Props of {@link Switch}. */
interface Props {
  /** Whether it is on. */
  on: boolean;
  /** Called with the new value when the user flips it. */
  onChange: (on: boolean) => void;
  /** What it turns on. */
  label: string;
  /** The line under the label, saying what happens. */
  note: string;
}

/** An on/off setting with the design's switch, read by screen readers as a switch. */
export function Switch({ on, onChange, label, note }: Props) {
  return (
    <label className="settings-switch">
      <input type="checkbox" role="switch" checked={on} onChange={(event) => onChange(event.target.checked)} />
      <span className={`sw${on ? " on" : ""}`} aria-hidden="true" />
      <span>
        <span className="strong">{label}</span>
        <span className="t-cap settings-switch-note">{note}</span>
      </span>
    </label>
  );
}
