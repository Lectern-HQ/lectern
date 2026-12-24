import type { ComponentProps } from "react";

/** Props of {@link Button}: a button's own, with how it looks. */
interface Props extends ComponentProps<"button"> {
  /** `outline` (the default), `primary` for the main action, `danger` for one that cannot be
   *  undone, `quiet` for text alone. */
  tone?: "outline" | "primary" | "danger" | "quiet";
  /** The large one, for the one action of a page. */
  large?: boolean;
}

/** A button with the design's look. It never submits a form unless given `type="submit"`. */
export function Button({ tone = "outline", large = false, className, ...rest }: Props) {
  const names = ["btn", `btn-${tone}`, large && "btn-lg", className].filter(Boolean);
  return <button type="button" {...rest} className={names.join(" ")} />;
}
