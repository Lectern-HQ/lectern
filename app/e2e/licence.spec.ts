/** Settings, Licence: the free lectures, a key that is wrong or good, the plan it gives,
 *  renewal, removing the key, an ended plan and the Keychain. */

import { expect, test, type Page } from "@playwright/test";

import { ACTIVATION_OFFLINE, ALL_FREE_LEFT, KEY_REVOKED, NO_KEYCHAIN, NO_PLAN, plan, PLAN_ENDED, TOO_MANY_MACS, TWO_MACS } from "../tests/answers";
import { answer, CHANNEL, expectCall, expectNothingCutOff, finish, hold, openApp, refuse, sendAsking, sidebar } from "./app";
import { openSettings } from "./settings";

/** Opens Settings on the Licence tab, with Rust's licence `licence`; returns the tab. */
function openLicence(page: Page, licence = NO_PLAN) {
  return openSettings(page, "Licence", { licence_status: licence, open_plan_page: null, remove_licence: NO_PLAN, licence_macs: TWO_MACS });
}

test("refuses a key that does not check out, and activates one that does", async ({ page }) => {
  const panel = await openLicence(page);
  await expect(panel.getByText("2 of 3 left")).toBeVisible();
  await expectNothingCutOff(page);
  await refuse(page, "activate_licence", "This key is not valid. Check that you copied all of it, then try again.");
  await panel.getByLabel("Licence key").fill("bad.key");
  await panel.getByRole("button", { name: "Activate" }).click();
  await expectCall(page, "activate_licence", { key: "bad.key" });
  await expect(panel.getByRole("alert")).toContainText("This key is not valid.");
  await expect(panel.getByRole("alert")).toContainText("Write to support@lecternstudy.com.");
  await expect(panel.getByLabel("Licence key")).toHaveValue("bad.key");
  await expectNothingCutOff(page);
  for (const command of ["activate_licence", "licence_status", "renew_licence"]) await answer(page, command, { ...NO_PLAN, plan: plan() });
  await panel.getByLabel("Licence key").fill("good.key");
  await panel.getByRole("button", { name: "Activate" }).click();
  await expectCall(page, "activate_licence", { key: "good.key" });
  await expect(panel.getByRole("heading", { name: "Yearly plan" })).toBeVisible();
  await expect(panel.getByText("sam@example.com")).toBeVisible();
});

for (const [state, refusal] of [
  ["is on 3 Macs already", TOO_MANY_MACS],
  ["was revoked", KEY_REVOKED],
  ["cannot be activated offline", ACTIVATION_OFFLINE],
]) {
  test(`says so when Rust did not activate a key that ${state}, and keeps the key`, async ({ page }) => {
    const panel = await openLicence(page);
    await refuse(page, "activate_licence", refusal);
    await panel.getByLabel("Licence key").fill("good.key");
    await panel.getByRole("button", { name: "Activate" }).click();
    await expectCall(page, "activate_licence", { key: "good.key" });
    await expect(panel.getByRole("alert")).toHaveText(`${refusal} Paid and still stuck? Write to support@lecternstudy.com.`);
    await expect(panel.getByLabel("Licence key")).toHaveValue("good.key");
    await expectNothingCutOff(page);
  });
}

test("says a Yearly plan renews, opens the manage page and removes the key after asking", async ({ page }) => {
  const panel = await openLicence(page, { ...NO_PLAN, plan: plan() });
  await expect(panel.getByText("Renews automatically. Valid until 19 March 2027.")).toBeVisible();
  await panel.getByRole("button", { name: "Manage or cancel your plan" }).click();
  await expectCall(page, "open_plan_page", { page: "manage" });
  await panel.getByRole("button", { name: "Remove key" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Remove this key?" });
  await expect(dialog).toContainText("this computer is freed, so the key can be used on another");
  await expectNothingCutOff(page);
  await dialog.getByRole("button", { name: "Keep key" }).click();
  await expect(dialog).toHaveCount(0);
  await panel.getByRole("button", { name: "Remove key" }).click();
  await dialog.getByRole("button", { name: "Remove key" }).click();
  await expectCall(page, "remove_licence");
  await expect(panel.getByText("2 of 3 left")).toBeVisible();
});

test("shows a Semester plan by its name, renewing like the others, with a manage link", async ({ page }) => {
  const panel = await openLicence(page, { ...NO_PLAN, plan: plan({ plan: "semester" }) });
  await expect(panel.getByRole("heading", { name: "Semester plan" })).toBeVisible();
  await expect(panel.getByText("Renews automatically. Valid until 19 March 2027.")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Manage or cancel your plan" })).toBeVisible();
});

test("says while Rust renews, then that the plan was not renewed", async ({ page }) => {
  await openApp(page, { licence_status: { ...NO_PLAN, plan: plan() } });
  await hold(page, "renew_licence");
  await sidebar(page, "Settings").click();
  await page.getByRole("tab", { name: "Licence" }).click();
  const panel = page.getByRole("tabpanel", { name: "Licence" });
  await expectCall(page, "renew_licence", { onAsking: CHANNEL });
  await sendAsking(page);
  await expect(panel.getByText("Renewing your plan quietly. Valid until 19 March 2027.")).toBeVisible();
  await finish(page, "renew_licence", { ...NO_PLAN, plan: plan(), notice: "notRenewed" });
  await expect(panel.getByText("Not renewed. Valid until 19 March 2027.")).toBeVisible();
});

test("says to write to support when the licence service could not renew the plan", async ({ page }) => {
  const panel = await openLicence(page, { ...NO_PLAN, plan: plan(), notice: "needsSupport" });
  await expect(panel.getByText("Could not be renewed. Write to support@lecternstudy.com. Valid until 19 March 2027.")).toBeVisible();
});

test("says Lectern needs the Keychain instead of a count, and Try again asks Rust again", async ({ page }) => {
  const panel = await openLicence(page, NO_KEYCHAIN);
  await expect(panel.getByText("Needs Keychain access")).toBeVisible();
  await expect(panel.getByText(/choose Always Allow when your Mac asks/)).toBeVisible();
  await expectNothingCutOff(page);
  await answer(page, "licence_status", ALL_FREE_LEFT);
  await panel.getByRole("button", { name: "Try again" }).click();
  await expect(panel.getByText("3 of 3 left")).toBeVisible();
});

test("after a plan ended, offers a field for a new key and the plans", async ({ page }) => {
  const panel = await openLicence(page, PLAN_ENDED);
  await expect(panel.getByText("Ended", { exact: true })).toBeVisible();
  await expect(panel.getByText(/^Your plan ended on 19 March 2027\. Lectern is back on the free lectures, and they are used\./)).toBeVisible();
  await panel.getByRole("button", { name: "Enter a new key" }).click();
  await expect(panel.getByLabel("New licence key")).toBeVisible();
  await expectNothingCutOff(page);
  await panel.getByRole("button", { name: "See plans" }).click();
  await expect(page.getByRole("heading", { name: "Choose a plan" })).toBeVisible();
});

test("says so when Rust could not read the licence", async ({ page }) => {
  const reason = "the settings could not be read";
  const panel = await openSettings(page, "Licence", {}, { licence_status: reason, renew_licence: reason });
  await expect(panel.getByText(/could not read its licence/)).toBeVisible();
});
