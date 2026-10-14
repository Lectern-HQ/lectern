import { LANGUAGES, type LanguageCode } from "../job/languages";
import { Icon } from "./Icons";

/** Props of {@link LanguagePicker}. */
interface Props {
  /** The selected language. */
  value: LanguageCode;
  /** Called with the new language when the user picks one. */
  onChange: (value: LanguageCode) => void;
}

/** The picker for the transcript's language, English by default. */
export function LanguagePicker({ value, onChange }: Props) {
  return (
    <label className="field field-lg language-picker">
      <select
        className="bare"
        aria-label="Transcript language"
        value={value}
        onChange={(e) => onChange(e.target.value as LanguageCode)}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.label}
          </option>
        ))}
      </select>
      <Icon name="chevron" small />
    </label>
  );
}
