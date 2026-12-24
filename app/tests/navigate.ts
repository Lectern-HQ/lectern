/** The ways through the window's pages that several interface tests take. */

import { fireEvent, screen, within } from "@testing-library/react";

import { LINK } from "./answers";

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

/** Pastes `link` on the home page and waits until it is found fine. */
export async function pasteLink(link = LINK) {
  fireEvent.change(await screen.findByLabelText("Lecture link"), { target: { value: link } });
  await screen.findByRole("checkbox", { name: TEACHER });
}

/** The tick box that must be ticked before anything starts. */
export const TEACHER = "My teacher allows downloading this recording";

/** The label of the field for a licence key on the Plans page. */
export const KEY_FIELD = "Already bought? Paste your key";

/** Ticks that the teacher allows downloading. */
export function allow() {
  fireEvent.click(screen.getByRole("checkbox", { name: TEACHER }));
}

/** Presses Transcribe. */
export function pressTranscribe() {
  fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Transcribe" }));
}
