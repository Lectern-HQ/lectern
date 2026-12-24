/** Text that must be read whole: the lectures' titles, Settings' transcripts folder and the
 *  language chosen, at both window sizes. `expectNothingCutOff` leaves these to this file. */

import { expect, test, type Locator, type Page } from "@playwright/test";

import { GENERAL, LINK } from "../tests/answers";
import { expectNothingCutOff, openApp } from "./app";
import { openSettings } from "./settings";

/** The width each of `texts` needs and the width it has, for those cut short. */
function cutShort(texts: Locator) {
  return texts.evaluateAll((all) =>
    all.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => `${el.textContent}: ${el.scrollWidth}px in ${el.clientWidth}px`),
  );
}

test("shows each usual lecture title whole", async ({ page }) => {
  await openApp(page);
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

/** How much wider than its room the text of the picker's chosen line is, in pixels. The page
 *  gives the room rounded, so less than 1 is none. */
function overflow(picker: Locator) {
  return picker.evaluate((select: HTMLSelectElement) => {
    const { font, paddingLeft, paddingRight } = getComputedStyle(select);
    const pen = document.createElement("canvas").getContext("2d")!;
    pen.font = font;
    const room = select.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
    return pen.measureText(select.selectedOptions[0].label).width - room;
  });
}

/** Checks that `picker`, on "Detect automatically", shows it whole, and a short choice at the
 *  design's width. */
async function expectToFitLanguages(page: Page, picker: Locator) {
  await expect(picker).toHaveValue("auto");
  expect(await overflow(picker)).toBeLessThan(1);
  await expectNothingCutOff(page);
  await picker.selectOption("en");
  await expect(picker).toHaveValue("en");
  expect((await picker.boundingBox())?.width).toBe(160);
}

/** Rust's settings with the longest language chosen. */
const LONGEST = { general_settings: { ...GENERAL, language: "auto" }, choose_language: GENERAL };

test("shows the longest language whole in Settings, and a short one at the design's width", async ({ page }) => {
  const panel = await openSettings(page, "Lectures", LONGEST);
  await expectToFitLanguages(page, panel.getByLabel("Spoken language"));
});

test("shows the longest language whole on the home page, and a short one at the design's width", async ({ page }) => {
  await openApp(page, LONGEST);
  await page.getByLabel("Lecture link").fill(LINK);
  await expectToFitLanguages(page, page.getByLabel("Spoken language"));
});
