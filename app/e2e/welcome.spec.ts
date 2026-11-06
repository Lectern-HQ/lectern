/** The first run's welcome: what Lectern does, and Continue to the browser list. */

import { expect, test } from "@playwright/test";

import { FIRST_RUN } from "../tests/answers";
import { expectNothingCutOff, openApp } from "./app";

test("says what Lectern does and leads to the browser list", async ({ page }) => {
  await openApp(page, { browsers: FIRST_RUN });
  await expect(page.getByText("Everything stays on your computer.")).toBeVisible();
  await expect(page.getByText("Step 1 of 4")).toBeVisible();
  await expect(page.getByRole("img", { name: "Lectern" })).toBeVisible();
  for (const step of ["Download your lecture from your university's site.", "Download the speech model, once.", "Transcribe on your computer."]) {
    await expect(page.getByText(step)).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Continue" })).toBeInViewport();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Which browser do you watch your lectures in?" })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByText("Everything stays on your computer.")).toBeVisible();
});
