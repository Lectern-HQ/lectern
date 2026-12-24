import type { ReactNode } from "react";

import type { ExportFormat } from "../api/tauri";
import { EXPORTS } from "../job/exports";
import { Menu, type MenuButtonProps } from "./Menu";

/** Props of {@link ExportMenu}. */
interface Props {
  /** Called with the format the user picks. */
  onExport: (format: ExportFormat) => void;
  /** Draws the button that opens the menu. */
  button: (props: MenuButtonProps) => ReactNode;
}

/** The formats a transcript can be saved in, in a menu under its button. */
export function ExportMenu({ onExport, button }: Props) {
  const items = EXPORTS.map(({ format, name }) => ({ label: name, hint: `.${format}`, onSelect: () => onExport(format) }));
  return <Menu label="Save a copy as" items={items} button={button} />;
}
