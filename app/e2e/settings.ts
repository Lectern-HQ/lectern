/** Opening Settings and its pages, for the Settings specs. */

import { expect, type Page } from "@playwright/test";

import { openApp, openPage } from "./app";

/** Opens the app with `answers` (and `refusals`), then Settings; returns its group `title`. */
export async function openSettings(page: Page, title: "Lectures" | "Logins" | "Plan" | "App", answers: Record<string, unknown> = {}, refusals = {}) {
  await openApp(page, answers, refusals);
  await openPage(page, "Settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  return page.getByRole("region", { name: title, exact: true });
}

/** Opens the app as `openSettings` does, then Privacy; returns the page. */
export async function openPrivacy(page: Page, answers: Record<string, unknown> = {}) {
  const app = await openSettings(page, "App", answers);
  await app.getByRole("button", { name: "Read" }).click();
  await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
  return page.getByRole("main");
}
