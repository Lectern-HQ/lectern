import { Icon } from "./Icons";

/** One choice of a {@link Select}. */
export interface SelectOption {
  /** What it stands for. */
  readonly value: string;
  /** The words shown. */
  readonly label: string;
}

/** Props of {@link Select}. */
interface Props {
  /** The field's name for screen readers. */
  label: string;
  /** The choices, in order. */
  options: readonly SelectOption[];
  /** The selected choice's value. */
  value: string;
  /** Called with the value of the choice the user picks. */
  onChange: (value: string) => void;
}

/** The system's own picker with the design's look. Its style fits its width to the chosen
 *  words through `data-chosen`. */
export function Select({ label, options, value, onChange }: Props) {
  const chosen = options.find((option) => option.value === value);
  return (
    <span className="select" data-chosen={chosen?.label}>
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Icon name="chevron" small />
    </span>
  );
}
