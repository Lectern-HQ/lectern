import { useState } from "react";

import type { ExportFormat } from "../api/tauri";
import { EXPORTS } from "../job/exports";
import { Icon } from "./Icons";

/** Props of {@link ExportMenu}. */
interface Props {
  /** Called with the format the user picks. */
  onExport: (format: ExportFormat) => void;
  /** Draws the button as an icon only, with this as its accessible name (for a row). */
  iconLabel?: string;
}

/** The Export button and its menu of formats. */
export function ExportMenu({ onExport, iconLabel }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <div className="menu-anchor">
      <button
        className={iconLabel ? "ib" : "btn"}
        type="button"
        aria-label={iconLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {iconLabel ? (
          <Icon name="download" small />
        ) : (
          <>
            Export
            <Icon name="chevron" small />
          </>
        )}
      </button>
      {open && (
        <div className="menu" role="menu" aria-label="Export as">
          {EXPORTS.map(({ format, name }) => (
            <button
              className="menu-item"
              type="button"
              role="menuitem"
              key={format}
              onClick={() => {
                setOpen(false);
                onExport(format);
              }}
            >
              <span className="code strong">.{format}</span>
              <span className="text2">{name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
