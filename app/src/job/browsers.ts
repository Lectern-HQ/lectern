import type { BrowserChoice } from "../api/tauri";

/** The chosen browser's name, such as `Dia`, or nothing when none is chosen (or outside the app). */
export function chosenBrowser(choice: BrowserChoice | null | undefined): string | undefined {
  return choice?.browsers.find((b) => b.id === choice.chosen)?.name;
}
