/** The app on Windows: a first run without a word of macOS, Show in folder, the whole folder
 *  path, and logging in inside Lectern when Chrome or Edge keep their login. */

import { expect, test } from "@playwright/test";

import { GENERAL, LINK, MODELS_NEW, TRANSCRIPT, WINDOWS_FOLDER } from "../tests/answers";
import { calls, expectCall, expectNothingCutOff, fail, finish, openApp, sendDone, startTranscribing } from "./app";
import { openPrivacy, openSettings } from "./settings";

/** Rust's answer to `platform` on Windows. */
const WINDOWS = { platform: "windows" };

/** A finished transcript saved in the Windows folder. */
const WINDOWS_TRANSCRIPT = { ...TRANSCRIPT, folder: WINDOWS_FOLDER };

test("goes from the welcome to the download, naming nothing of a Mac", async ({ page }) => {
  await openApp(page, { ...WINDOWS, model_status: MODELS_NEW });
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Getting Lectern ready" })).toBeVisible();
  await expect(page.getByText(/macOS|Mac|Keychain|Full Disk Access/)).toHaveCount(0);
  await expectNothingCutOff(page);
});

test("says Show in folder, and shows the whole folder a transcript was saved in", async ({ page }) => {
  await openApp(page, { ...WINDOWS, show_transcript: null });
  await startTranscribing(page);
  await sendDone(page);
  await finish(page, "start_job", WINDOWS_TRANSCRIPT);
  await expect(page.getByText(`in ${WINDOWS_FOLDER}.`, { exact: false })).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Open transcript" }).click();
  await page.getByRole("button", { name: "Show in folder" }).click();
  await expectCall(page, "show_transcript", { id: 7 });
  await expect(page.getByRole("button", { name: "Show in Finder" })).toHaveCount(0);
  await expectNothingCutOff(page);
});

test("logs in inside Lectern when Chrome keeps its login to itself", async ({ page }) => {
  await openApp(page, { ...WINDOWS, log_in_inside: true });
  await startTranscribing(page);
  await fail(page, "start_job", { kind: "appBound", browser: "Google Chrome" });
  await expect(page.getByText(/Log in here, or log in with another browser\./)).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Log in inside Lectern" }).click();
  await expectCall(page, "log_in_inside", { link: LINK });
  await expect.poll(async () => (await calls(page, "start_job")).length).toBe(2);
});

test("says to close an open browser and try again, or log in inside Lectern", async ({ page }) => {
  await openApp(page, { ...WINDOWS, log_in_inside: false });
  await startTranscribing(page);
  await fail(page, "start_job", { kind: "browserOpen", browser: "Microsoft Edge" });
  await expect(page.getByText("Close Microsoft Edge first")).toBeVisible();
  await expect(page.getByText(/Close every Microsoft Edge window, then try again\. Or log in here, inside Lectern\./)).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open System Settings" })).toHaveCount(0);
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Log in inside Lectern" }).click();
  await expectCall(page, "log_in_inside", { link: LINK });
  await expect(page.getByText("Close Microsoft Edge first")).toBeVisible();
});

test("names no Keychain on the Privacy page", async ({ page }) => {
  const panel = await openPrivacy(page, WINDOWS);
  await expect(panel.getByText(/a random id for this computer, kept in Windows Credential Manager for your account\./)).toBeVisible();
  await expect(panel.getByText(/Keychain/)).toHaveCount(0);
  await expectNothingCutOff(page);
});

test("shows the whole output folder in Settings", async ({ page }) => {
  const panel = await openSettings(page, "General", { ...WINDOWS, general_settings: { ...GENERAL, outputFolder: WINDOWS_FOLDER } });
  await expect(panel.getByText(WINDOWS_FOLDER)).toBeVisible();
  await expect(panel.getByText(/saved on this PC only\./)).toBeVisible();
  await expectNothingCutOff(page);
});
