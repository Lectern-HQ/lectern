import { percentOf } from "../job/units";

/** What makes an element a progress bar for screen readers: `label` names what it measures and
 *  `share` (0 to 1) is said as a percentage. */
export function progressProps(share: number, label: string) {
  return {
    role: "progressbar",
    "aria-label": label,
    "aria-valuemin": 0,
    "aria-valuemax": 100,
    "aria-valuenow": percentOf(share),
  } as const;
}
