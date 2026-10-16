import { useState } from "react";

import type { ExportFormat } from "../api/tauri";
import { Icon } from "./Icons";

/** The formats offered, in the design's order, with their names. */
const FORMATS: readonly { format: ExportFormat; name: string }[] = [
  { format: "txt", name: "Plain text" },
  { format: "srt", name: "Subtitles" },
  { format: "vtt", name: "Web subtitles" },
];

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
          {FORMATS.map(({ format, name }) => (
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
