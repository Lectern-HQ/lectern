/** Plans: the three plans without a key (cards, or rows under 860px), Your plan while a
 *  plan is active, and the Keychain that cannot be read. */

import { expect, test, type Page } from "@playwright/test";

import { ALL_FREE_LEFT, NO_KEYCHAIN, NO_PLAN, plan, PLAN_ENDED } from "../tests/answers";
import { answer, calls, expectCall, expectNothingCutOff, openApp, openPage } from "./app";

/** Opens the Plans screen from Settings' Licence tab, with Rust's licence `licence`. */
async function openPlans(page: Page, licence = NO_PLAN) {
  await openApp(page, { licence_status: licence, open_plan_page: null });
  await openPage(page, "Plans");
}

/** The left and top of each plan's box, in order. */
async function planBoxes(page: Page) {
  const plans = page.getByRole("region", { name: "Choose a plan" }).getByRole("listitem");
  await expect(plans).toHaveCount(3);
  return Promise.all((await plans.all()).map(async (item) => (await item.boundingBox())!));
}

test("without a key, offers three plans, each Buy opening its page through Rust", async ({ page }) => {
  await openPlans(page);
  const plans = page.getByRole("region", { name: "Choose a plan" });
  await expect(plans.getByText(/2 of 3 free lectures left\./)).toBeVisible();
  await expect(plans.getByText("Best value")).toBeVisible();
  await expect(plans.getByText(/No VAT is charged/)).toBeVisible();
  await expectNothingCutOff(page);
  for (const name of ["monthly", "semester", "yearly"]) {
    await plans.getByRole("button", { name: `Buy ${name}` }).click();
    await expectCall(page, "open_plan_page", { page: name });
  }
  await plans.getByRole("button", { name: "Enter your key" }).click();
  await expect(page.getByRole("tab", { name: "Licence" })).toHaveAttribute("aria-selected", "true");
});

test("draws the plans side by side, or as rows under 860px", async ({ page }) => {
  await openPlans(page);
  const boxes = await planBoxes(page);
  if (page.viewportSize()!.width < 860) {
    expect(new Set(boxes.map((box) => box.x)).size).toBe(1);
    expect(boxes[0].y).toBeLessThan(boxes[1].y);
    expect(boxes[1].y).toBeLessThan(boxes[2].y);
  } else {
    expect(new Set(boxes.map((box) => box.y)).size).toBe(1);
    expect(boxes[0].x).toBeLessThan(boxes[1].x);
  }
});

test("with a Monthly key, shows Your plan with Manage your plan and nothing to buy", async ({ page }) => {
  await openPlans(page, { ...NO_PLAN, plan: plan({ plan: "monthly" }) });
  const yours = page.getByRole("region", { name: "Your plan" });
  await expect(yours.getByRole("heading", { name: "Monthly" })).toBeVisible();
  await expect(yours.getByText("Active until 19 March 2027.")).toBeVisible();
  await expect(yours.getByRole("button", { name: /^Buy/ })).toHaveCount(0);
  await expectNothingCutOff(page);
  await yours.getByRole("button", { name: "Manage your plan" }).click();
  await expectCall(page, "open_plan_page", { page: "manage" });
  await yours.getByRole("button", { name: "Settings, Licence" }).click();
  await expect(page.getByRole("tab", { name: "Licence" })).toHaveAttribute("aria-selected", "true");
});

test("says on Your plan when the plan will not renew", async ({ page }) => {
  await openPlans(page, { ...NO_PLAN, plan: plan(), notice: "notRenewed" });
  await expect(page.getByText("Your plan will not renew: it was cancelled, or a payment failed.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Manage your plan" })).toBeVisible();
});

test("with a Semester key, shows Your plan with its end date and Manage your plan", async ({ page }) => {
  await openPlans(page, { ...NO_PLAN, plan: plan({ plan: "semester" }) });
  const yours = page.getByRole("region", { name: "Your plan" });
  await expect(yours.getByRole("heading", { name: "Semester" })).toBeVisible();
  await expect(yours.getByText("Active until 19 March 2027.")).toBeVisible();
  await expect(yours.getByRole("button")).toHaveText(["Manage your plan", "Settings, Licence"]);
  await expectNothingCutOff(page);
});

test("after a plan ended, offers every plan again", async ({ page }) => {
  await openPlans(page, PLAN_ENDED);
  const plans = page.getByRole("region", { name: "Choose a plan" });
  await expect(plans.getByText(/Your 3 free lectures are used\./)).toBeVisible();
  await expect(plans.getByRole("button", { name: /^Buy/ })).toHaveCount(3);
});

test("says how to give access to the Keychain, and Try again asks Rust again", async ({ page }) => {
  await openPlans(page, NO_KEYCHAIN);
  const plans = page.getByRole("region", { name: "Choose a plan" });
  await expect(plans.getByText(/Lectern needs access to the Keychain to count your free lectures\./)).toBeVisible();
  await expectNothingCutOff(page);
  const before = (await calls(page, "licence_status")).length;
  await answer(page, "licence_status", ALL_FREE_LEFT);
  await plans.getByRole("button", { name: "Try again" }).click();
  await expect(plans.getByText(/3 of 3 free lectures left\./)).toBeVisible();
  expect((await calls(page, "licence_status")).length).toBeGreaterThan(before);
});
