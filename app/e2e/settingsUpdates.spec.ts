/** Settings, General's cards: the speech model, and Updates with its check and install. */

import { expect, test } from "@playwright/test";

import { CHANNEL, answer, expectCall, expectNothingCutOff, finish, hold } from "./app";
import { openSettings } from "./settings";

test("shows the installed speech model with its size", async ({ page }) => {
  await openSettings(page, "General");
  const card = page.getByRole("region", { name: "Speech model" });
  await expect(card).toContainText("Installed");
  await expect(card).toContainText("English, French, German, Italian. 1.6 GB, saved on this Mac only.");
});

test("names the version, shows the check while it runs, and says what it found", async ({ page }) => {
  await openSettings(page, "General");
  const card = page.getByRole("region", { name: "Updates" });
  await expect(card.getByText(/^Lectern \d+\.\d+\.\d+ is up to date\.$/)).toBeVisible();
  await expect(card.getByText(/^Last checked today at \d\d:\d\d\.$/)).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await expectNothingCutOff(page);
  await hold(page, "check_update");
  await card.getByRole("button", { name: "Check for updates" }).click();
  await expect(card.getByRole("status")).toHaveText("Checking for updates...");
  await expect(card.getByRole("button", { name: "Check for updates" })).toBeDisabled();
  await finish(page, "check_update", { kind: "failed", problem: "offline" });
  await expect(card.getByText("Lectern could not check for updates. Check your internet connection, then try again.")).toBeVisible();
  await expect(card.getByRole("button", { name: "Download from lecternstudy.com" })).toHaveCount(0);
  await answer(page, "check_update", { kind: "available", version: "9.0.0" });
  await card.getByRole("button", { name: "Retry" }).click();
  await expect(card.getByText("Lectern 9.0.0 is available")).toBeVisible();
  await card.getByRole("button", { name: "Install and restart" }).click();
  await expectCall(page, "install_update", { onProgress: CHANNEL });
  await expect(card.getByRole("progressbar", { name: /^Downloading Lectern/ })).toBeVisible();
});

test("has no Updates card while updates are not set up", async ({ page }) => {
  await openSettings(page, "General", { check_update: { kind: "notSetUp" } });
  await expectCall(page, "check_update");
  await expect(page.getByRole("region", { name: "Updates" })).toHaveCount(0);
});
