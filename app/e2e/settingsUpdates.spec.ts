/** Settings, App: the speech model, and this version with its check and install. */

import { expect, test } from "@playwright/test";

import { CHANNEL, answer, expectCall, expectNothingCutOff, finish, hold } from "./app";
import { openSettings } from "./settings";

test("names the version and the speech model, shows the check while it runs, and says what it found", async ({ page }) => {
  const group = await openSettings(page, "App");
  await expect(group.getByText("Installed, 1.6 GB")).toBeVisible();
  await expect(group.getByText(/^Lectern \d+\.\d+\.\d+$/)).toBeVisible();
  await expect(group.getByRole("status")).toHaveText("Up to date");
  await hold(page, "check_update");
  await group.getByRole("button", { name: "Check for updates" }).click();
  await expect(group.getByRole("status")).toHaveText("Checking for updates…");
  await expect(group.getByRole("button", { name: "Check for updates" })).toBeDisabled();
  await finish(page, "check_update", { kind: "failed", problem: "other" });
  await expect(group.getByText(/^Lectern could not check for updates\. Something went wrong\./)).toBeVisible();
  await expect(group.getByRole("button", { name: "Download from lecternstudy.com" })).toBeVisible();
  await expectNothingCutOff(page);
  await answer(page, "check_update", { kind: "available", version: "9.0.0" });
  await group.getByRole("button", { name: "Try again" }).click();
  await expect(group.getByText("Lectern 9.0.0 is available")).toBeVisible();
  await expectNothingCutOff(page);
  await group.getByRole("button", { name: "Install and restart" }).click();
  await expectCall(page, "install_update", { onProgress: CHANNEL });
  await expect(group.getByRole("progressbar", { name: /^Downloading Lectern/ })).toBeVisible();
});

test("offers no check while updates are not set up", async ({ page }) => {
  const group = await openSettings(page, "App", { check_update: { kind: "notSetUp" } });
  await expect(group.getByText(/^Lectern \d/)).toBeVisible();
  await expect(group.getByRole("button", { name: "Check for updates" })).toHaveCount(0);
});
