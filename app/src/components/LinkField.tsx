import type { Ref } from "react";

import type { LinkCheck } from "../api/tauri";
import { TextField } from "./TextField";

/** Props of {@link LinkField}. */
interface Props {
  /** The text in the field. */
  value: string;
  /** Called with the new text on each change. */
  onChange: (value: string) => void;
  /** Rust's check of the link, which the field's edge shows. */
  check: LinkCheck | null | undefined;
  /** The field itself, for the screen to move focus back to it. */
  inputRef?: Ref<HTMLInputElement>;
}

/** The large field where the lecture link is pasted. */
export function LinkField({ value, onChange, check, inputRef }: Props) {
  const typed = value.trim() ? "good" : undefined;
  return (
    <TextField
      ref={inputRef}
      size="large"
      className="link-field"
      state={check?.kind === "unusable" ? "bad" : typed}
      placeholder="Copy it from the address bar of your browser"
      aria-label="Lecture link"
      clearLabel="Clear the link"
      value={value}
      onChange={onChange}
      autoFocus
    />
  );
}
