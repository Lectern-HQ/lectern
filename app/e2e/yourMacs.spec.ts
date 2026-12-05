/** Settings, Licence, Your Macs: the key's Macs, freeing another one after asking, the yearly
 *  cap on frees, and no internet. */

import { expect, test, type Page } from "@playwright/test";

import { FREE_LIMIT, MACS_OFFLINE, NO_PLAN, ONE_MAC, plan, TWO_MACS } from "../tests/answers";
import { answer, expectCall, expectNothingCutOff } from "./app";
import { openSettings } from "./settings";

/** Opens Settings on the Licence tab with a Yearly key and Rust's `answers`; returns the Your Macs card. */
async function openYourMacs(page: Page, answers: Record<string, unknown> = {}, refusals = {}) {
  const withKey = { ...NO_PLAN, plan: plan() };
  const all = { licence_status: withKey, renew_licence: withKey, licence_macs: TWO_MACS, ...answers };
  const panel = await openSettings(page, "Licence", all, refusals);
  return panel.getByRole("region", { name: "Your computers" });
}

test("lists the key's Macs under the plan, this Mac without Free", async ({ page }) => {
  const card = await openYourMacs(page);
  await expect(card.getByRole("heading", { name: "Your computers (2 of 3)" })).toBeVisible();
  await expect(card.getByRole("listitem")).toHaveText(["This computer, activated 6 November 2026", "Activated 27 September 2026Free"]);
  await expect(card.getByText("You can free 2 more computers this year. Removing the key on a computer frees it without counting.")).toBeVisible();
  await expect(card.getByRole("button", { name: "Free" })).toHaveCount(1);
  await expectCall(page, "licence_macs");
  await expectNothingCutOff(page);
});

test("frees another Mac only once the user confirms", async ({ page }) => {
  const card = await openYourMacs(page, { free_mac: ONE_MAC });
  await card.getByRole("button", { name: "Free" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Free this computer?" });
  await expect(dialog).toContainText("The computer activated on 27 September 2026 stops counting");
  await expectNothingCutOff(page);
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await expect(dialog).toHaveCount(0);
  await card.getByRole("button", { name: "Free" }).click();
  await dialog.getByRole("button", { name: "Free computer" }).click();
  await expectCall(page, "free_mac", { machineId: TWO_MACS.macs[1].machineId });
  await expect(card.getByRole("heading", { name: "Your computers (1 of 3)" })).toBeVisible();
  await expect(card.getByText(/You can free 1 more computer this year\./)).toBeVisible();
});

test("says when the key freed as many Macs as it may this year", async ({ page }) => {
  const card = await openYourMacs(page, {}, { free_mac: FREE_LIMIT });
  await card.getByRole("button", { name: "Free" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Free computer" }).click();
  await expect(card.getByRole("alert")).toHaveText(FREE_LIMIT);
  await expect(card.getByRole("listitem")).toHaveCount(2);
  await expectNothingCutOff(page);
});

test("says the Macs need the internet, and lists them on Refresh once online", async ({ page }) => {
  const card = await openYourMacs(page, {}, { licence_macs: MACS_OFFLINE });
  await expect(card.getByRole("alert")).toHaveText(MACS_OFFLINE);
  await expect(card.getByRole("heading", { name: "Your computers" })).toBeVisible();
  await expectNothingCutOff(page);
  await answer(page, "licence_macs", TWO_MACS);
  await card.getByRole("button", { name: "Refresh" }).click();
  await expect(card.getByRole("heading", { name: "Your computers (2 of 3)" })).toBeVisible();
  await expect(card.getByRole("alert")).toHaveCount(0);
});
