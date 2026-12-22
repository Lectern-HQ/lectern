import { LANGUAGES, type LanguageCode } from "../job/languages";
import { Select } from "./Select";

/** Props of {@link LanguagePicker}. */
interface Props {
  /** The selected language. */
  value: LanguageCode;
  /** Called with the new language when the user picks one. */
  onChange: (value: LanguageCode) => void;
  /** The picker's name for screen readers. */
  label?: string;
}

/** The languages offered, as the picker lists them. */
const OPTIONS = LANGUAGES.map(({ code, label }) => ({ value: code, label }));

/** The picker for a transcript language. */
export function LanguagePicker({ value, onChange, label = "Transcript language" }: Props) {
  return <Select label={label} options={OPTIONS} value={value} onChange={onChange} />;
}
