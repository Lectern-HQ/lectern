/** The ways through the window's pages that several interface tests take. */

import { fireEvent, screen } from "@testing-library/react";

/** The titles of Settings' groups. */
type SettingsTitle = "Lectures" | "Logins" | "Plan" | "App";

/** Opens Settings from the home page's header; returns its group `title`. */
export async function openSettings(title: SettingsTitle = "Lectures"): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
  return screen.getByRole("region", { name: title });
}

/** Goes back to the home page with the header's button. */
export function goHome() {
  fireEvent.click(screen.getByRole("button", { name: "Lectures" }));
}

/** Opens the Privacy page from Settings; returns the page. */
export function openPrivacy(): HTMLElement {
  fireEvent.click(screen.getByRole("button", { name: "Read" }));
  return screen.getByRole("main");
}

/** Focuses `button` as a click would, then clicks it. */
export function press(button: HTMLElement) {
  button.focus();
  fireEvent.click(button);
}
