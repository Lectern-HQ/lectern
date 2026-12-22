import type { ComponentProps } from "react";

import { Icon, type IconName } from "./Icons";

/** Props of {@link IconButton}: a button's own, with its icon and name. */
interface Props extends Omit<ComponentProps<"button">, "children" | "aria-label"> {
  /** The icon drawn. */
  icon: IconName;
  /** What it does, for screen readers. */
  label: string;
  /** Draws the icon at 16 px, as for closing and stepping. */
  small?: boolean;
}

/** A square button with an icon alone. */
export function IconButton({ icon, label, small, className, ...rest }: Props) {
  return (
    <button type="button" {...rest} className={className ? `ib ${className}` : "ib"} aria-label={label}>
      <Icon name={icon} small={small} />
    </button>
  );
}
