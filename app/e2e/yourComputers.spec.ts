/** Settings, Your computers: asked for only on a click, removing another one after a question,
 *  the yearly cap, and no internet. */

import { expect, test, type Page } from "@playwright/test";

import { FREE_LIMIT, MACS_OFFLINE, NO_PLAN, ONE_MAC, plan, TWO_MACS } from "../tests/answers";
import { answer, calls, expectCall, expectNothingCutOff } from "./app";
import { openSettings } from "./settings";

/** Opens Settings with a Yearly key and presses Show your computers; returns their group. */
async function showComputers(page: Page, answers: Record<string, unknown> = {}, refusals = {}) {
  const all = { licence_status: { ...NO_PLAN, plan: plan() }, licence_macs: TWO_MACS, ...answers };
  const group = (await openSettings(page, "Plan", all, refusals)).getByRole("group", { name: "Your computers" });
  await expect(group).toBeVisible();
  expect(await calls(page, "licence_macs")).toEqual([]);
  await group.getByRole("button", { name: "Show your computers" }).click();
  await expectCall(page, "licence_macs");
  return group;
}

test("removes another computer only once the user confirms", async ({ page }) => {
  const group = await showComputers(page, { free_mac: ONE_MAC });
  await expect(group.getByText("2 of 3 in use. You can remove 2 more this year.")).toBeVisible();
  await expect(group.getByRole("listitem")).toHaveCount(2);
  await expectNothingCutOff(page);
  const remove = group.getByRole("button", { name: /^Remove/ });
  await remove.click();
  const dialog = page.getByRole("alertdialog", { name: "Remove this computer?" });
  await expectNothingCutOff(page);
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await expect(dialog).toHaveCount(0);
  await remove.click();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expectCall(page, "free_mac", { machineId: TWO_MACS.macs[1].machineId });
  await expect(group.getByText("1 of 3 in use. You can remove 1 more this year.")).toBeVisible();
  await expect(group).toBeFocused();
});

test("says when no removals are left this year", async ({ page }) => {
  const group = await showComputers(page, {}, { free_mac: FREE_LIMIT });
  await group.getByRole("button", { name: /^Remove/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(group.getByRole("alert")).toHaveText(FREE_LIMIT);
  await expect(group.getByRole("listitem")).toHaveCount(2);
  await expectNothingCutOff(page);
});

test("says the computers need the internet, and lists them on Try again once online", async ({ page }) => {
  const group = await showComputers(page, {}, { licence_macs: MACS_OFFLINE });
  await expect(group.getByRole("alert")).toHaveText(MACS_OFFLINE);
  await expectNothingCutOff(page);
  await answer(page, "licence_macs", TWO_MACS);
  await group.getByRole("button", { name: "Try again" }).click();
  await expect(group.getByText(/^2 of 3 in use\./)).toBeVisible();
});
