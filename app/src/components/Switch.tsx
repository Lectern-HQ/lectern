/** Props of {@link Switch}. */
interface Props {
  /** Whether it is on. */
  on: boolean;
  /** Called with the new value when the user flips it. */
  onChange: (on: boolean) => void;
  /** What it turns on, for screen readers; the words beside it are the `SettingRow`'s. */
  label: string;
}

/** An on/off setting, read by screen readers as a switch. */
export function Switch({ on, onChange, label }: Props) {
  return (
    <button className="switch" type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />
  );
}
