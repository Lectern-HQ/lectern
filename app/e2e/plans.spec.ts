/** Plans: the three plans, each paid for in the browser, and the field for the key. */

import { expect, test, type Page } from "@playwright/test";

import { ACTIVATION_OFFLINE, NO_PLAN, NOT_VALID, plan, TOO_MANY_MACS } from "../tests/answers";
import { answer, expectCall, expectNothingCutOff, goBack, hold, openApp, openPage, refuse } from "./app";

/** How much of the window's height a title bar can take from the page. */
const TITLE_BAR = 32;

/** Opens the Plans page from Settings; returns the key field. */
async function openPlans(page: Page) {
  await openApp(page, { open_plan_page: null });
  await openPage(page, "Plans");
  return page.getByLabel("Already bought? Paste your key");
}

/** The room kept between the key field and the window's bottom edge, in pixels. */
const ROOM_BELOW = 28;

test("opens at the key field from Add licence key, at the plans from See plans, and goes back to the plan in Settings", async ({ page }) => {
  const field = await openPlans(page);
  const group = page.getByRole("heading", { name: "Plan", exact: true });
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport({ ratio: 1 });
  const activate = page.getByRole("button", { name: "Activate" });
  await expect(activate).toBeInViewport({ ratio: 1 });
  const { y, height } = (await activate.boundingBox())!;
  // The page scrolls by whole pixels, and its boxes do not end on one.
  expect(Math.round(page.viewportSize()!.height - y - height)).toBeGreaterThanOrEqual(ROOM_BELOW);
  await goBack(page, "Settings");
  await expect(group).toBeFocused();
  await expect(group).toBeInViewport({ ratio: 1 });
  await goBack(page);
  await openPage(page, "Settings");
  await page.getByRole("button", { name: "See plans" }).click();
  await expect(page.getByRole("heading", { name: "Choose a plan" })).toBeInViewport({ ratio: 1 });
  expect(await page.locator(".app").evaluate((app) => app.scrollTop)).toBe(0);
  await goBack(page, "Settings");
  await expect(group).toBeFocused();
  await expect(group).toBeInViewport({ ratio: 1 });
});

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

for (const [what, refusal] of [
  ["is not valid", NOT_VALID],
  ["is active on 3 computers already", TOO_MANY_MACS],
  ["cannot be activated offline", ACTIVATION_OFFLINE],
]) {
  test(`shows the whole reason when a key ${what}, with the field ready for another`, async ({ page }) => {
    const { width, height } = page.viewportSize()!;
    await page.setViewportSize({ width, height: height - TITLE_BAR });
    const field = await openPlans(page);
    await refuse(page, "activate_licence", refusal);
    await field.fill("bad.key");
    await page.getByRole("button", { name: "Activate" }).press("Enter");
    const message = page.getByRole("alert");
    await expect(message).toContainText(refusal);
    await expect(message).toBeInViewport({ ratio: 1 });
    await expect(field).toBeInViewport({ ratio: 1 });
    await expect(field).toBeFocused();
    await expect(field).toHaveAccessibleDescription(await message.innerText());
  });
}

test("shows the whole line while a key is checked, and when there is none to check", async ({ page }) => {
  const field = await openPlans(page);
  await field.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Paste your key first.");
  await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 });
  await hold(page, "activate_licence");
  await field.fill("good.key");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await field.press("Enter");
  await expect(page.getByRole("status")).toHaveText("Checking your key…");
  await expect(page.getByRole("status")).toBeInViewport({ ratio: 1 });
});
