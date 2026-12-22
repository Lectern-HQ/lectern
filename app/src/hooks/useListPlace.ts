import { useLayoutEffect } from "react";

import { lineId } from "../job/lectures";

/** Where the user left the list of lectures to read one. */
export interface ListPlace {
  /** The lecture that was opened. */
  id: number;
  /** How far its line was from the window's top, in pixels. */
  top: number;
}

/** The element with the title of lecture `id` in the list, if it shows. */
const lineOf = (id: number) => document.getElementById(lineId(id));

/** Where the line of lecture `id` is in the window now, if the list shows it. */
export function placeOf(id: number): ListPlace | undefined {
  const line = lineOf(id);
  return line ? { id, top: line.getBoundingClientRect().top } : undefined;
}

/** Once the list shows again, puts the line the user left at `place` back there, with the focus
 *  on it. It does nothing if the user is already busy with something else on the page. */
export function useReturnTo(place: ListPlace | undefined) {
  useLayoutEffect(() => {
    const line = place && lineOf(place.id);
    if (!line || !document.activeElement?.matches("body, main")) return;
    const page = line.closest(".app");
    if (page) page.scrollTop += line.getBoundingClientRect().top - place.top;
    line.focus();
  }, [place]);
}
