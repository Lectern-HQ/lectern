import { useState } from "react";

import type { Drops } from "./useDrops";

/** The main screen's cookies.txt switch and its guide. */
export interface CookiesGuideState {
  /** Whether the switch is on: the guide is open or a dropped file is in use. */
  on: boolean;
  /** Whether the guide shows: open, and no dropped file is in use. */
  showGuide: boolean;
  /** Flips the switch; turning it off stops using a dropped file. */
  flip: (on: boolean) => void;
  /** Stops using the dropped file and opens the guide, to drop another. */
  changeFile: () => void;
}

/** The cookies.txt switch, as it follows the user and the dropped file; open at first when
 *  `openAtFirst` is set. */
export function useCookiesGuide(drops: Drops | undefined, openAtFirst = false): CookiesGuideState {
  const [open, setOpen] = useState(openAtFirst);
  const taken = Boolean(drops?.taken);
  return {
    on: open || taken,
    showGuide: open && !taken,
    flip: (on) => {
      if (!on && taken) drops?.forget();
      setOpen(on);
    },
    changeFile: () => {
      drops?.forget();
      setOpen(true);
    },
  };
}
