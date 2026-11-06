/** Text that must be read whole: History's titles and Settings' output folder, at both
 *  window sizes. `expectNothingCutOff` leaves these to this file. */

import { expect, test, type Locator, type Page } from "@playwright/test";

import { openApp, sidebar } from "./app";
import { openSettings } from "./settings";

/** The width each of `texts` needs and the width it has, for those cut short. */
function cutShort(texts: Locator) {
  return texts.evaluateAll((all) =>
    all.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => `${el.textContent}: ${el.scrollWidth}px in ${el.clientWidth}px`),
  );
}

/** Whether the window is the smallest size, where the bugs below show. */
const smallest = (page: Page) => page.viewportSize()!.width < 860;

test("shows each title in History whole", async ({ page }) => {
  // Bug found by this test: at 720 x 520 a 28-letter title gets 154px of the 193px it needs.
  test.fail(smallest(page), "History cuts short titles at 720 x 520");
  await openApp(page);
  await sidebar(page, "History").click();
  const titles = page.getByRole("listitem").getByRole("button", { name: /^(Macroeconomics|Droit)/ });
  await expect(titles).toHaveCount(2);
  expect(await cutShort(titles)).toEqual([]);
});

test("shows the default output folder in Settings whole", async ({ page }) => {
  // Bug found by this test: at 720 x 520 "~/Documents/Lectern Transcripts" gets 157px of 267px.
  test.fail(smallest(page), "Settings cuts the output folder at 720 x 520");
  const panel = await openSettings(page, "General");
  const folder = panel.getByText("~/Documents/Lectern Transcripts");
  await expect(folder).toBeVisible();
  expect(await cutShort(folder)).toEqual([]);
});
