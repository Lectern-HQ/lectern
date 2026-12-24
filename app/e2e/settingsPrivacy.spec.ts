/** The Privacy page: opened from Settings, read whole, and left the way the user came. The words
 *  are checked in `tests/Privacy.test.tsx`. */

import { expect, test } from "@playwright/test";

import { expectNothingCutOff, goBack } from "./app";
import { openPrivacy } from "./settings";

test("opens from Settings and leads back there", async ({ page }) => {
  const main = await openPrivacy(page);
  await expect(main.getByRole("heading", { level: 2 })).toHaveCount(6);
  await expectNothingCutOff(page);
  await goBack(page, "Settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("leads back to the Privacy row, not the top of Settings", async ({ page }) => {
  await openPrivacy(page);
  await goBack(page, "Settings");
  await expect(page.getByRole("region", { name: "App" }).getByRole("button", { name: "Read" })).toBeInViewport({ ratio: 1 });
});
