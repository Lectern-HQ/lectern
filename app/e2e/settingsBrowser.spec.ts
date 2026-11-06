/** Settings, Browser: the chosen browser, saved through Rust, and which browsers have a
 *  login for the last site. */

import { expect, test } from "@playwright/test";

import { DIA_CHOSEN, expectCall, expectNothingCutOff, sidebar } from "./app";
import { openSettings } from "./settings";

test("changes the browser through Rust and still shows it after going back and forth", async ({ page }) => {
  const panel = await openSettings(page, "Browser", { choose_browser: { ...DIA_CHOSEN, chosen: "safari" } });
  await expect(panel.getByRole("radio", { name: /^Dia/ })).toBeChecked();
  await expectNothingCutOff(page);
  await panel.getByRole("radio", { name: /^Safari/ }).check();
  await expectCall(page, "choose_browser", { id: "safari" });
  await sidebar(page, "Transcribe").click();
  await expect(page.getByText("Using your Safari login")).toBeVisible();
  await sidebar(page, "Settings").click();
  await page.getByRole("tab", { name: "Browser" }).click();
  await expect(page.getByRole("radio", { name: /^Safari/ })).toBeChecked();
});

test("keeps the old browser when Rust cannot save the choice", async ({ page }) => {
  const panel = await openSettings(page, "Browser", {}, { choose_browser: "disk" });
  await panel.getByRole("radio", { name: /^Safari/ }).click();
  await expectCall(page, "choose_browser", { id: "safari" });
  await expect(panel.getByRole("radio", { name: /^Dia/ })).toBeChecked();
});

test("says which browsers have a login for the last site", async ({ page }) => {
  const panel = await openSettings(page, "Browser");
  await expectCall(page, "site_logins");
  await expect(panel.getByText("Last site: mediaserver.unige.ch")).toBeVisible();
  await expect(panel.getByText("Login found for mediaserver.unige.ch")).toBeVisible();
  await expect(panel.getByText("No login for mediaserver.unige.ch")).toBeVisible();
});

test("shows no login lines before the first job", async ({ page }) => {
  const panel = await openSettings(page, "Browser", { site_logins: { site: null, loggedIn: [] } });
  await expectCall(page, "site_logins");
  await expect(panel.getByText(/Login found|No login|Last site/)).toHaveCount(0);
});

test("says Lectern found no browser when Rust gives no list", async ({ page }) => {
  const panel = await openSettings(page, "Browser", {}, { browsers: "outside the app" });
  await expect(panel.getByText(/found no browser it can read/)).toBeVisible();
});
