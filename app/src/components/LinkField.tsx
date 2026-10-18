import { useId } from "react";

import { Icon } from "./Icons";

/** Props of {@link LinkField}. */
interface Props {
  /** The text in the field. */
  value: string;
  /** Called with the new text on each change. */
  onChange: (value: string) => void;
  /** Shown under the line, as an alert, when the text is not a usable link. */
  problem?: string;
}

/** The large ruled line where the lecture link is pasted, with where the link comes from above it. */
export function LinkField({ value, onChange, problem }: Props) {
  const hintId = useId();
  return (
    <div className="link-group">
      <p className="t-small text2 link-how">
        Open the lecture in your browser, copy its address from the top bar, and paste it here.
      </p>
      <label className="hero-field">
        <Icon name="link" />
        <input
          className="bare"
          type="text"
          placeholder="Paste a lecture link"
          aria-label="Lecture link"
          aria-describedby={hintId}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          autoFocus
        />
      </label>
      <div className="t-cap" id={hintId} role={problem ? "alert" : undefined}>
        {problem ?? "You can also drop a cookies.txt anywhere in this window."}
      </div>
    </div>
  );
}
