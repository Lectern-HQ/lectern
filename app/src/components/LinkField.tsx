import type { Ref } from "react";

import { TextField } from "./TextField";

/** Props of {@link LinkField}. */
interface Props {
  /** The text in the field. */
  value: string;
  /** Called with the new text on each change. */
  onChange: (value: string) => void;
  /** The field itself, for the screen to move focus back to it. */
  inputRef?: Ref<HTMLInputElement>;
}

/** The large field where the lecture link is pasted, with where the link comes from above it. */
export function LinkField({ value, onChange, inputRef }: Props) {
  return (
    <div className="link-group">
      <p className="t-small text2 link-how">
        Open the lecture in your browser, copy its address from the top bar, and paste it here.
      </p>
      <TextField
        ref={inputRef}
        size="large"
        placeholder="Paste a lecture link"
        aria-label="Lecture link"
        clearLabel="Clear the link"
        value={value}
        onChange={onChange}
        autoFocus
      />
    </div>
  );
}
