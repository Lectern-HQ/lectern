/** The first run's browser list: the best guess, the choice saved through Rust, and none found. */

import { expect, test, type Page } from "@playwright/test";

import { FIRST_RUN, NO_BROWSERS } from "../tests/answers";
import { expectCall, expectNothingCutOff, openApp, refuse } from "./app";

/** Opens the browser list of the first run, with Rust's `browsers` answer and its answer to
 *  the choice, Firefox saved. */
async function openList(page: Page, browsers = FIRST_RUN, choose: unknown = { ...FIRST_RUN, chosen: "firefox" }) {
  await openApp(page, { browsers, choose_browser: choose });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Which browser do you watch your lectures in?" })).toBeVisible();
}

test("selects the best guess, and a browser that needs nothing goes straight on", async ({ page }) => {
  await openList(page);
  await expect(page.getByRole("radio", { name: /^Safari/ })).toBeChecked();
  await expect(page.getByText("Best guess")).toBeVisible();
  await expect(page.getByText("You can change this later in Settings.")).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("radio", { name: /^Firefox/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expectCall(page, "choose_browser", { id: "firefox" });
  await expect(page.getByLabel("Lecture link")).toBeVisible();
});

test("goes on even if Rust cannot save the choice", async ({ page }) => {
  await openList(page);
  await refuse(page, "choose_browser", "disk");
  await page.getByRole("radio", { name: /^Firefox/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Lecture link")).toBeVisible();
});

test("says so when no browser is installed, and keeps Continue off", async ({ page }) => {
  await openList(page, NO_BROWSERS);
  await expect(page.getByText(/found no browser it can read/)).toBeVisible();
  await expect(page.getByText(/Install a browser such as Safari/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  await expectNothingCutOff(page);
});
