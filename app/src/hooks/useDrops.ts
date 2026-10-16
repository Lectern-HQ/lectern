import { useCallback, useEffect, useState } from "react";

import { forgetDropped, watchDrops, type DropEvent } from "../api/tauri";

/** What the window shows about files dragged onto it, as Rust reported it. */
export interface Drops {
  /** Whether files are being dragged over the window. */
  hovering: boolean;
  /** The name of the cookies.txt Rust took, if any. */
  taken?: string;
  /** Why the last drop was refused, if it was. */
  refused?: string;
  /** Stops using the dropped cookies.txt. */
  forget: () => void;
}

/** What Rust's drop event changes in `drops`; Rust says which file is still in use. */
function apply(drops: Omit<Drops, "forget">, event: DropEvent): Omit<Drops, "forget"> {
  switch (event.kind) {
    case "hover":
      return { ...drops, hovering: true };
    case "leave":
      return { ...drops, hovering: false };
    case "taken":
      return { hovering: false, taken: event.fileName };
    case "refused":
      return { hovering: false, taken: event.kept ?? undefined, refused: event.reason };
  }
}

/** Listens, once, for files dragged onto the window; Rust takes a cookies.txt and says so. */
export function useDrops(): Drops {
  const [drops, setDrops] = useState<Omit<Drops, "forget">>({ hovering: false });
  useEffect(() => {
    // Outside the app there is nothing to listen to.
    watchDrops((event) => setDrops((d) => apply(d, event))).catch(() => undefined);
  }, []);
  const forget = useCallback(() => {
    void forgetDropped().then(() => setDrops({ hovering: false }));
  }, []);
  return { ...drops, forget };
}
