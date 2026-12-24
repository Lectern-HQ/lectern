import { useId } from "react";

/** Props of {@link Checkbox}. */
interface Props {
  /** Whether it is ticked. */
  checked: boolean;
  /** Called with the new value when the user clicks it. */
  onChange: (checked: boolean) => void;
  /** What ticking it says. */
  label: string;
  /** The explanation under the label. */
  note?: string;
  /** Why it must be ticked first, after the user went on without it. */
  error?: string;
}

/** A checkbox with its explanation, and in red what is missing while it is not ticked. */
export function Checkbox({ checked, onChange, label, note, error }: Props) {
  const id = useId();
  const described = [note && `${id}-note`, error && `${id}-error`].filter(Boolean).join(" ");
  return (
    <div>
      <label className="check">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          aria-labelledby={`${id}-label`}
          aria-describedby={described || undefined}
          aria-invalid={error ? true : undefined}
        />
        <span>
          <span className="check-label" id={`${id}-label`}>
            {label}
          </span>
          {note && (
            <span className="check-note" id={`${id}-note`}>
              {note}
            </span>
          )}
        </span>
      </label>
      {error && (
        <p className="problem check-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
