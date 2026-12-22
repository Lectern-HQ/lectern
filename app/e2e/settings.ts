/** Opening Settings on a tab, for the Settings specs. */

import { expect, type Page } from "@playwright/test";

import { openApp, openPage } from "./app";

/** Opens the app with `answers` (and `refusals`), then Settings on `tab`; returns the tab. */
export async function openSettings(page: Page, tab: string, answers: Record<string, unknown> = {}, refusals = {}) {
  await openApp(page, answers, refusals);
  await openPage(page, "Settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await page.getByRole("tab", { name: tab }).click();
  return page.getByRole("tabpanel", { name: tab });
}

/** Opens the app as `openSettings` does, then Privacy from the General tab; returns the page. */
export async function openPrivacy(page: Page, answers: Record<string, unknown> = {}) {
  const general = await openSettings(page, "General", answers);
  await general.getByRole("button", { name: "Read" }).click();
  await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
  return page.getByRole("main");
}
