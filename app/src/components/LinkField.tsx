import type { Ref } from "react";

import { Icon } from "./Icons";

/** Props of {@link LinkField}. */
interface Props {
  /** The text in the field. */
  value: string;
  /** Called with the new text on each change. */
  onChange: (value: string) => void;
  /** The field itself, for the screen to move focus back to it. */
  inputRef?: Ref<HTMLInputElement>;
}

/** The large ruled line where the lecture link is pasted, with where the link comes from above it. */
export function LinkField({ value, onChange, inputRef }: Props) {
  return (
    <div className="link-group">
      <p className="t-small text2 link-how">
        Open the lecture in your browser, copy its address from the top bar, and paste it here.
      </p>
      <label className="hero-field">
        <Icon name="link" />
        <input
          ref={inputRef}
          className="bare"
          type="text"
          placeholder="Paste a lecture link"
          aria-label="Lecture link"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          autoFocus
        />
      </label>
    </div>
  );
}
