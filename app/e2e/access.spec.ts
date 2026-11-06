/** The first run's permission step: the Keychain, Full Disk Access, or both, with the way
 *  to System Settings through Rust. */

import { expect, test, type Page } from "@playwright/test";

import { FIRST_RUN } from "../tests/answers";
import { expectCall, expectNothingCutOff, openApp, refuse } from "./app";

/** Picks `browser` in the first run and goes on to its permission step, with Rust answering
 *  the choice as saved. */
async function choose(page: Page, browser: string) {
  const chosen = FIRST_RUN.browsers.find((b) => b.name === browser)?.id ?? null;
  await openApp(page, { browsers: FIRST_RUN, choose_browser: { ...FIRST_RUN, chosen }, open_full_disk_access_settings: null });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("radio", { name: new RegExp(`^${browser}`) }).check();
  await page.getByRole("button", { name: "Continue" }).click();
}

test("explains the Keychain dialog for a browser that needs the Keychain only", async ({ page }) => {
  await choose(page, "Dia");
  await expect(page.getByRole("heading", { name: "macOS will ask for permission" })).toBeVisible();
  await expect(page.getByText(/the key Dia keeps for your logins/)).toBeVisible();
  await expect(page.getByRole("img", { name: /Drawing of the macOS dialog/ })).toBeVisible();
  await expect(page.getByRole("main").getByRole("button")).toHaveText(["Back", "Continue"]);
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("radio", { name: /^Dia/ })).toBeChecked();
});

test("says what Full Disk Access allows, and opens System Settings through Rust", async ({ page }) => {
  await choose(page, "Safari");
  await expect(page.getByRole("heading", { name: "Safari needs Full Disk Access" })).toBeVisible();
  await expect(page.getByText("Step 3 of 4")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(
    "What this allowsFull Disk Access lets an app read all your files, Mail and Messages included.",
  );
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Open System Settings" }).click();
  await expectCall(page, "open_full_disk_access_settings");
  await refuse(page, "open_full_disk_access_settings", "System Settings can be opened only on macOS");
  await page.getByRole("button", { name: "Open System Settings" }).click();
  await expect(
    page.getByText("System Settings did not open. Open it from the Apple menu, then follow the steps above."),
  ).toBeVisible();
});

test("leads back to the browser list from Choose another browser and Back", async ({ page }) => {
  await choose(page, "Safari");
  await page.getByRole("button", { name: "Choose another browser" }).click();
  await expect(page.getByRole("heading", { name: "Which browser do you watch your lectures in?" })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("radio", { name: /^Safari/ })).toBeChecked();
});

test("explains both for a browser that needs Full Disk Access and the Keychain", async ({ page }) => {
  await choose(page, "Google Chrome");
  await expect(page.getByRole("heading", { name: "Google Chrome needs Full Disk Access" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "macOS will ask for permission" })).toBeVisible();
  await expect(page.getByRole("img", { name: /Drawing of the macOS dialog/ })).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Lecture link")).toBeVisible();
});
