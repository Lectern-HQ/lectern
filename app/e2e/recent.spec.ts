/** The main screen before the first transcript, and its Recent list after. */

import { expect, test } from "@playwright/test";

import { expectCall, expectNothingCutOff, openApp, refuse } from "./app";

test("says where the link comes from and that transcripts will appear under Recent", async ({ page }) => {
  await openApp(page, { history_rows: [] });
  await expect(page.getByRole("heading", { name: "Recent" })).toBeVisible();
  await expect(page.getByText("Your transcripts will appear here. They are saved on this computer only.")).toBeVisible();
  await expect(page.getByText("Example: https://mediaserver.unige.ch/play/311754")).toBeVisible();
  await expect(page.getByRole("button", { name: "See all" })).toHaveCount(0);
  await expectNothingCutOff(page);
});

test("lists the latest transcripts, opens one through Rust and goes back", async ({ page }) => {
  await openApp(page);
  const recent = page.getByRole("region", { name: "Recent" });
  await expect(recent.getByText("French, 2 Oct 2026, 2h 02min")).toBeVisible();
  await expectNothingCutOff(page);
  await recent.getByRole("button", { name: /Droit des obligations/ }).click();
  await expectCall(page, "open_history", { id: 1 });
  await expect(page.getByRole("heading", { name: "Macroeconomics II, Lecture 7" })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByLabel("Lecture link")).toBeVisible();
});

test("says why a transcript could not be opened, and See all leads to History", async ({ page }) => {
  await openApp(page);
  await refuse(page, "open_history", "this transcript's files could not be read: gone");
  const recent = page.getByRole("region", { name: "Recent" });
  await recent.getByRole("button", { name: /Droit des obligations/ }).click();
  await expect(page.getByText("This transcript's files could not be read: gone.")).toBeVisible();
  await recent.getByRole("button", { name: "See all" }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
});
