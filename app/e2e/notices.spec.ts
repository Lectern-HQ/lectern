/** The notices on the home page: that logging in is simpler, near the end of a plan or when
 *  this Mac could not be activated at start, and an update with its install from the header. */

import { expect, test } from "@playwright/test";

import { NO_BROWSER_LOGIN, NO_PLAN, plan } from "../tests/answers";
import { CHANNEL, calls, expectCall, expectNothingCutOff, fail, openApp, sendProgress } from "./app";

test("shows a plan that was not renewed, with Manage your plan, until OK", async ({ page }) => {
  await openApp(page, { licence_status: { ...NO_PLAN, plan: plan(), notice: "notRenewed" }, open_plan_page: null });
  const main = page.getByRole("main");
  await expect(main.getByText("Your plan was not renewed")).toBeVisible();
  await expect(main.getByText(/Your Yearly plan stays active until 19 March 2027/)).toBeVisible();
  await expectNothingCutOff(page);
  await main.getByRole("button", { name: "Manage your plan" }).click();
  await expectCall(page, "open_plan_page", { page: "manage" });
  await main.getByRole("button", { name: "OK" }).click();
  await expect(main.getByText("Your plan was not renewed")).toHaveCount(0);
});

test("says to write to support, without Manage your plan, when the plan could not be renewed", async ({ page }) => {
  await openApp(page, { licence_status: { ...NO_PLAN, plan: plan(), notice: "needsSupport" } });
  await expect(page.getByText("Your plan could not be renewed")).toBeVisible();
  await expect(page.getByRole("button", { name: "Manage your plan" })).toHaveCount(0);
});

test("asks to go online once when renewing could not reach the licence service", async ({ page }) => {
  await openApp(page, { licence_status: { ...NO_PLAN, plan: plan(), notice: "connectToRenew" } });
  await expect(page.getByText("Go online once before 19 March 2027")).toBeVisible();
});

test("says how to free a Mac when the saved key could not be activated at start", async ({ page }) => {
  await openApp(page, { licence_status: { ...NO_PLAN, plan: plan({ plan: "semester" }), notice: "tooManyMacs" } });
  const main = page.getByRole("main");
  await expect(main.getByText("This computer is not counted for your key")).toBeVisible();
  await expect(main.getByText(/remove another under Your computers in Settings/)).toBeVisible();
  await expectNothingCutOff(page);
});

test("installs a new version from the header with its progress, and offers Try again when it failed", async ({ page }) => {
  await openApp(page, { check_update: { kind: "available", version: "0.9.0" } });
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Update to 0.9.0" }).click();
  await expectCall(page, "install_update", { onProgress: CHANNEL });
  await sendProgress(page, { done: 12e6, total: 40e6, minutesLeft: null });
  await expectNothingCutOff(page);
  await expect(page.getByText("Downloading Lectern 0.9.0")).toBeVisible();
  await expect(page.getByRole("progressbar", { name: /^Downloading Lectern/ })).toHaveAttribute("aria-valuenow", "30");
  await fail(page, "install_update", { kind: "updateFailed", problem: "offline" });
  await expect(page.getByRole("alert")).toContainText("Lectern 0.9.0 could not be installed");
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(async () => (await calls(page, "install_update")).length).toBe(2);
});

test("says a copy that cannot check an update cannot update itself, with the download page", async ({ page }) => {
  await openApp(page, { check_update: { kind: "available", version: "0.9.0" } });
  await page.getByRole("button", { name: "Update to 0.9.0" }).click();
  await fail(page, "install_update", { kind: "updateFailed", problem: "cannotVerify" });
  await expect(page.getByRole("alert")).toContainText("This copy of Lectern cannot update itself.");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Download from lecternstudy.com" }).click();
  await expectCall(page, "open_plan_page", { page: "download" });
});

test("stops the update download with Cancel and offers the version again", async ({ page }) => {
  await openApp(page, { check_update: { kind: "available", version: "0.9.0" } });
  await page.getByRole("button", { name: "Update to 0.9.0" }).click();
  await sendProgress(page, { done: 12e6, total: 40e6, minutesLeft: null });
  await page.getByRole("button", { name: "Cancel" }).click();
  await expectCall(page, "cancel_job");
  await fail(page, "install_update", { kind: "cancelled" });
  await expect(page.getByRole("button", { name: "Update to 0.9.0" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("shows no notice when the app is up to date or the check failed", async ({ page }) => {
  await openApp(page, {}, { check_update: "offline" });
  await expect(page.getByLabel("Lecture link")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Update to/ })).toHaveCount(0);
});

test("says once that logging in is simpler: OK reads no browser from then on", async ({ page }) => {
  await openApp(page, { browser_login: { ...NO_BROWSER_LOGIN, noticeDue: true }, use_browser_login: NO_BROWSER_LOGIN });
  await expect(page.getByText("Logging in is simpler now")).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "OK" }).click();
  await expectCall(page, "use_browser_login", { on: false });
  await expect(page.getByText("Logging in is simpler now")).toHaveCount(0);
});

test("keeps the browser's login from the same notice, and shows where it is chosen", async ({ page }) => {
  await openApp(page, { browser_login: { ...NO_BROWSER_LOGIN, noticeDue: true }, use_browser_login: { ...NO_BROWSER_LOGIN, on: true } });
  await page.getByRole("button", { name: "Keep using my browser" }).press("Enter");
  await expectCall(page, "use_browser_login", { on: true });
  await expect(page.getByRole("tab", { name: "Browser" })).toHaveAttribute("aria-selected", "true");
});
