/** Plans: the three plans, each paid for in the browser, and the field for the key. */

import { expect, test, type Page } from "@playwright/test";

import { NO_PLAN, plan, TOO_MANY_MACS } from "../tests/answers";
import { answer, expectCall, expectNothingCutOff, goBack, openApp, openPage, refuse } from "./app";

/** Opens the Plans page from Settings; returns the key field. */
async function openPlans(page: Page) {
  await openApp(page, { open_plan_page: null });
  await openPage(page, "Plans");
  return page.getByLabel("Already bought? Paste your key");
}

test("offers three plans, each Buy opening its page through Rust", async ({ page }) => {
  await openPlans(page);
  await expect(page.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByText(/No VAT is charged/)).toBeVisible();
  await expectNothingCutOff(page);
  for (const name of ["yearly", "semester", "monthly"]) {
    await page.getByRole("button", { name: `Buy ${name}` }).click();
    await expectCall(page, "open_plan_page", { page: name });
  }
});

test("keeps a refused key in the field, and shows the plan in Settings once one is active", async ({ page }) => {
  const field = await openPlans(page);
  await refuse(page, "activate_licence", TOO_MANY_MACS);
  await field.fill("good.key");
  await field.press("Enter");
  await expectCall(page, "activate_licence", { key: "good.key" });
  await expect(page.getByRole("alert")).toHaveText(`${TOO_MANY_MACS} Paid and still stuck? Write to support@lecternstudy.com.`);
  await expect(field).toHaveValue("good.key");
  await expectNothingCutOff(page);
  for (const command of ["activate_licence", "licence_status", "renew_licence"]) await answer(page, command, { ...NO_PLAN, plan: plan() });
  await page.getByRole("button", { name: "Activate" }).click();
  await expect(page.getByRole("heading", { name: "Plan", exact: true })).toBeFocused();
  await expect(page.getByText("Bought with sam@example.com")).toBeInViewport();
  await goBack(page);
  await expect(page.getByLabel("Lecture link")).toBeVisible();
});
