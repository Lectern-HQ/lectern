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
  /** The icon button's tooltip, a short word beside its longer accessible name. */
  iconTitle?: string;
}

/** The Export button and its menu of formats. */
export function ExportMenu({ onExport, iconLabel, iconTitle }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <div className="menu-anchor">
      <button
        className={iconLabel ? "ib" : "btn"}
        type="button"
        aria-label={iconLabel}
        title={iconTitle}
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
          <div className="t-cap menu-label">Export as</div>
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
              <span className="strong">{name}</span>
              <span className="code text2">.{format}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
