/** The first run as a whole: the welcome, the browser, the permission and the model steps. */

import { expect, test, type Page } from "@playwright/test";

import { FIRST_RUN, MODELS_INSTALLED, MODELS_MISSING } from "../tests/answers";
import { expectCall, expectNothingCutOff, finish, openApp, sendProgress } from "./app";

/** Goes from the welcome to the permission step with Dia. */
async function toThePermissionStep(page: Page) {
  await expect(page.getByText("Everything stays on your computer.")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: /^Dia/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expectCall(page, "choose_browser", { id: "dia" });
}

test("goes from the welcome to the main screen", async ({ page }) => {
  await openApp(page, { browsers: FIRST_RUN, choose_browser: { ...FIRST_RUN, chosen: "dia" }, model_status: MODELS_MISSING });
  await toThePermissionStep(page);
  await expect(page.getByRole("heading", { name: "macOS will ask for permission" })).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Download the speech model" })).toBeVisible();
  await expect(page.getByText("Step 4 of 4")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  await page.getByRole("button", { name: "Download" }).click();
  await sendProgress(page, { done: 1_625_000_000, total: 1_625_000_000, minutesLeft: null });
  await finish(page, "install_models", MODELS_INSTALLED);
  await expect(page.getByText("Installed")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Lecture link")).toBeVisible();
  await expectNothingCutOff(page);
});

test("is skipped once a browser was chosen", async ({ page }) => {
  await openApp(page);
  await expect(page.getByLabel("Lecture link")).toBeVisible();
  await expect(page.getByText("Everything stays on your computer.")).toHaveCount(0);
});
