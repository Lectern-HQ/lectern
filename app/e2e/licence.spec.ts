/** Settings, Plan: the free lectures, an active plan and its renewal, removing the key, an ended
 *  plan and the Keychain. */

import { expect, test, type Page } from "@playwright/test";

import { ALL_FREE_LEFT, NO_KEYCHAIN, NO_PLAN, plan, PLAN_ENDED } from "../tests/answers";
import { answer, CHANNEL, expectCall, expectNothingCutOff, finish, hold, openApp, openPage, sendAsking } from "./app";
import { openSettings } from "./settings";

/** Opens Settings with Rust's licence `licence`; returns its Plan group. */
function openPlan(page: Page, licence = NO_PLAN) {
  return openSettings(page, "Plan", { licence_status: licence, open_plan_page: null, remove_licence: NO_PLAN });
}

test("says a Yearly plan renews, opens the manage page and removes the key after asking", async ({ page }) => {
  const group = await openPlan(page, { ...NO_PLAN, plan: plan() });
  await expect(group.getByText("Renews automatically. Valid until 19 March 2027.")).toBeVisible();
  await expectNothingCutOff(page);
  await group.getByRole("button", { name: "Manage" }).click();
  await expectCall(page, "open_plan_page", { page: "manage" });
  const remove = group.getByRole("button", { name: "Remove key" });
  await remove.click();
  const dialog = page.getByRole("alertdialog", { name: "Remove this key?" });
  await expectNothingCutOff(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(remove).toBeFocused();
  await remove.click();
  await dialog.getByRole("button", { name: "Remove key" }).click();
  await expectCall(page, "remove_licence");
  await expect(group.getByText("2 of 3 left. After that, Lectern needs a plan.")).toBeVisible();
  await expect(group.getByRole("heading", { name: "Plan" })).toBeFocused();
});

test("says while Rust renews, then that the plan was not renewed", async ({ page }) => {
  await openApp(page, { licence_status: { ...NO_PLAN, plan: plan() } });
  await hold(page, "renew_licence");
  await openPage(page, "Settings");
  await expectCall(page, "renew_licence", { onAsking: CHANNEL });
  await sendAsking(page);
  await expect(page.getByText("Renewing your plan quietly. Valid until 19 March 2027.")).toBeVisible();
  await finish(page, "renew_licence", { ...NO_PLAN, plan: plan(), notice: "notRenewed" });
  await expect(page.getByText("Not renewed. Valid until 19 March 2027.")).toBeVisible();
});

test("says Lectern needs the Keychain instead of a count, and Try again asks Rust again", async ({ page }) => {
  const group = await openPlan(page, NO_KEYCHAIN);
  await expect(group.getByText(/choose Always Allow when your Mac asks/)).toBeVisible();
  await expectNothingCutOff(page);
  await answer(page, "licence_status", ALL_FREE_LEFT);
  await group.getByRole("button", { name: "Try again" }).click();
  await expect(group.getByText(/^3 of 3 left\./)).toBeVisible();
});

test("after a plan ended, offers the plans and a new key", async ({ page }) => {
  const group = await openPlan(page, PLAN_ENDED);
  await expect(group.getByText("Yearly plan ended")).toBeVisible();
  await expect(group.getByRole("button")).toHaveText(["See plans", "Add a new key", "Remove key"]);
  await expectNothingCutOff(page);
  await group.getByRole("button", { name: "See plans" }).click();
  await expect(page.getByRole("heading", { name: "Choose a plan" })).toBeVisible();
});

test("says so when Rust could not read the licence", async ({ page }) => {
  const reason = "the settings could not be read";
  const group = await openSettings(page, "Plan", {}, { licence_status: reason, renew_licence: reason });
  await expect(group.getByText(/could not read your licence/)).toBeVisible();
});
