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
  /** Whether it is for one more lecture, under the ones that run or wait: a smaller field. */
  another: boolean;
  /** Whether it takes the focus as it shows. */
  autoFocus: boolean;
  /** The field itself, for the screen to move focus back to it. */
  inputRef?: Ref<HTMLInputElement>;
}

/** The field where the lecture link is pasted. */
export function LinkField({ value, onChange, check, another, autoFocus, inputRef }: Props) {
  const typed = value.trim() ? "good" : undefined;
  return (
    <TextField
      ref={inputRef}
      size={another ? "medium" : "large"}
      className="link-field"
      state={check?.kind === "unusable" ? "bad" : typed}
      placeholder={another ? "Paste another lecture link" : "Copy it from the address bar of your browser"}
      aria-label={another ? "Another lecture link" : "Lecture link"}
      clearLabel="Clear the link"
      value={value}
      onChange={onChange}
      autoFocus={autoFocus}
    />
  );
}
