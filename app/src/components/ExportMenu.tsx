import { useState } from "react";

import type { ExportFormat } from "../api/tauri";
import { EXPORTS } from "../job/exports";
import { Icon } from "./Icons";

/** The Export button and its menu of formats. */
export function ExportMenu({ onExport }: { onExport: (format: ExportFormat) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="menu-anchor">
      <button
        className="btn"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Export
        <Icon name="chevron" small />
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
