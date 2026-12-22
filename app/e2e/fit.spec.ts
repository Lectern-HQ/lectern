/** Text that must be read whole: History's titles and Settings' transcripts folder, at both
 *  window sizes. `expectNothingCutOff` leaves these to this file. */

import { expect, test, type Locator } from "@playwright/test";

import { openApp, openPage } from "./app";
import { openSettings } from "./settings";

/** The width each of `texts` needs and the width it has, for those cut short. */
function cutShort(texts: Locator) {
  return texts.evaluateAll((all) =>
    all.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => `${el.textContent}: ${el.scrollWidth}px in ${el.clientWidth}px`),
  );
}

test("shows each title in History whole", async ({ page }) => {
  await openApp(page);
  await openPage(page, "History");
  const titles = page.getByRole("listitem").getByRole("button", { name: /^(Macroeconomics|Droit)/ });
  await expect(titles).toHaveCount(2);
  expect(await cutShort(titles)).toEqual([]);
});

test("shows the default transcripts folder in Settings whole", async ({ page }) => {
  const panel = await openSettings(page, "Lectures");
  const folder = panel.getByText("~/Documents/Lectern Transcripts");
  await expect(folder).toBeVisible();
  expect(await cutShort(folder)).toEqual([]);
});
