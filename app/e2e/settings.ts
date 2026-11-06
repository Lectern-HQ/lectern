/** Opening Settings on a tab, for the Settings specs. */

import { expect, type Page } from "@playwright/test";

import { openApp, sidebar } from "./app";

/** Opens the app with `answers` (and `refusals`), then Settings on `tab`; returns the tab. */
export async function openSettings(page: Page, tab: string, answers: Record<string, unknown> = {}, refusals = {}) {
  await openApp(page, answers, refusals);
  await sidebar(page, "Settings").click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await page.getByRole("tab", { name: tab }).click();
  return page.getByRole("tabpanel", { name: tab });
}
