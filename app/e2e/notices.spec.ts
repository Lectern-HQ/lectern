/** The notices on the main screen near the end of a plan or when this Mac
 *  could not be activated at start, and the update notice with its install. */

import { expect, test } from "@playwright/test";

import { NO_PLAN, plan } from "../tests/answers";
import { CHANNEL, calls, expectCall, expectNothingCutOff, fail, openApp, sendProgress } from "./app";

test("shows a plan that was not renewed, with Manage plan, until dismissed", async ({ page }) => {
  await openApp(page, { licence_status: { ...NO_PLAN, plan: plan(), notice: "notRenewed" }, open_plan_page: null });
  const main = page.getByRole("main");
  await expect(main.getByText("Your plan was not renewed")).toBeVisible();
  await expect(main.getByText(/Your Yearly plan stays active until 19 March 2027/)).toBeVisible();
  await expectNothingCutOff(page);
  await main.getByRole("button", { name: "Manage plan" }).click();
  await expectCall(page, "open_plan_page", { page: "manage" });
  await main.getByRole("button", { name: "Dismiss" }).click();
  await expect(main.getByText("Your plan was not renewed")).toHaveCount(0);
});

test("says to write to support, without Manage plan, when the plan could not be renewed", async ({ page }) => {
  await openApp(page, { licence_status: { ...NO_PLAN, plan: plan(), notice: "needsSupport" } });
  await expect(page.getByText("Your plan could not be renewed")).toBeVisible();
  await expect(page.getByRole("button", { name: "Manage plan" })).toHaveCount(0);
});

test("asks to go online once when renewing could not reach the licence service", async ({ page }) => {
  await openApp(page, { licence_status: { ...NO_PLAN, plan: plan(), notice: "connectToRenew" } });
  await expect(page.getByText("Connect to the internet once before 19 March 2027")).toBeVisible();
});

test("says how to free a Mac when the saved key could not be activated at start", async ({ page }) => {
  await openApp(page, { licence_status: { ...NO_PLAN, plan: plan({ plan: "semester" }), notice: "tooManyMacs" } });
  const main = page.getByRole("main");
  await expect(main.getByText("This computer is not counted for your key")).toBeVisible();
  await expect(main.getByText(/free one on Your computers in Settings, Licence/)).toBeVisible();
  await expectNothingCutOff(page);
});

test("offers a new version, installs it with its progress, and offers Retry when it failed", async ({ page }) => {
  await openApp(page, { check_update: { kind: "available", version: "0.9.0" } });
  await expect(page.getByText("Lectern 0.9.0 is available")).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Install and restart" }).click();
  await expectCall(page, "install_update", { onProgress: CHANNEL });
  await sendProgress(page, { done: 12e6, total: 40e6, minutesLeft: null });
  await expect(page.getByText("Downloading Lectern 0.9.0")).toBeVisible();
  await expect(page.getByRole("progressbar", { name: /^Downloading Lectern/ })).toHaveAttribute("aria-valuenow", "30");
  await fail(page, "install_update", { kind: "updateFailed", problem: "offline" });
  await expect(page.getByRole("alert")).toContainText("Lectern 0.9.0 could not be installed");
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(async () => (await calls(page, "install_update")).length).toBe(2);
});

test("says a copy that cannot check an update cannot update itself, with the download page", async ({ page }) => {
  await openApp(page, { check_update: { kind: "available", version: "0.9.0" } });
  await page.getByRole("button", { name: "Install and restart" }).click();
  await fail(page, "install_update", { kind: "updateFailed", problem: "cannotVerify" });
  await expect(page.getByRole("alert")).toContainText("This copy of Lectern cannot update itself.");
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Download from lecternstudy.com" }).click();
  await expectCall(page, "open_plan_page", { page: "download" });
});

test("stops the update download with Cancel and offers the version again", async ({ page }) => {
  await openApp(page, { check_update: { kind: "available", version: "0.9.0" } });
  await page.getByRole("button", { name: "Install and restart" }).click();
  await sendProgress(page, { done: 12e6, total: 40e6, minutesLeft: null });
  await page.getByRole("button", { name: "Cancel" }).click();
  await expectCall(page, "cancel_job");
  await fail(page, "install_update", { kind: "cancelled" });
  await expect(page.getByText("Lectern 0.9.0 is available")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("shows no notice when the app is up to date or the check failed", async ({ page }) => {
  await openApp(page, {}, { check_update: "offline" });
  await expect(page.getByLabel("Lecture link")).toBeVisible();
  await expect(page.getByText(/is available/)).toHaveCount(0);
});
