import type { ComponentProps, ReactNode } from "react";

import { Icon } from "./Icons";
import { IconButton } from "./IconButton";

/** Props of {@link TextField}: an input's own, with how it looks. */
interface Props extends Omit<ComponentProps<"input">, "size" | "onChange" | "value"> {
  /** The text in the field. */
  value: string;
  /** Called with the new text on each change. */
  onChange: (value: string) => void;
  /** `large` for the home page's link, `medium` for the next link during a job, `small` (the
   *  default) for the rest, `search` with the magnifier. */
  size?: "large" | "medium" | "small" | "search";
  /** The edge: `good` once what is typed is fine, `bad` once it is not. */
  state?: "good" | "bad";
  /** Names the button that empties the field; without it there is none. */
  clearLabel?: string;
  /** Shown after the input, such as a match count. */
  children?: ReactNode;
}

/** A one-line text field. Name it with `aria-label`, or with `id` and a label of its own;
 *  `className` places the whole field. */
export function TextField({ value, onChange, size = "small", state, clearLabel, className, children, ...rest }: Props) {
  const names = ["field", `field-${size}`, state && `field-${state}`, className].filter(Boolean);
  return (
    // A click beside the text focuses the input, as in a label, without naming it.
    <div className={names.join(" ")} onClick={(event) => event.target === event.currentTarget && focusInput(event.currentTarget)}>
      {size === "search" && <Icon name="search" />}
      <input
        type={size === "search" ? "search" : "text"}
        spellCheck={false}
        {...rest}
        aria-invalid={state === "bad" || undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {children}
      {clearLabel && value && (
        <IconButton
          icon="close"
          label={clearLabel}
          small
          onClick={(event) => {
            onChange("");
            focusInput(event.currentTarget.parentElement);
          }}
        />
      )}
    </div>
  );
}

/** Moves the focus to the input inside `field`. */
export function focusInput(field: HTMLElement | null) {
  field?.querySelector("input")?.focus();
}
