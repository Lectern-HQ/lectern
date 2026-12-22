/** A job that fails: why and what to do, Retry with the same job, and the ways out. */

import { expect, test } from "@playwright/test";

import { LINK } from "../tests/answers";
import { CHANNEL, calls, expectCall, expectNothingCutOff, fail, openApp, sendDone, sendState, startTranscribing } from "./app";

test("shows why a step failed and what to do, and retries the same job", async ({ page }) => {
  await openApp(page);
  await page.getByLabel("Lecture link").fill(LINK);
  await page.getByLabel("Spoken language").selectOption("de");
  await startTranscribing(page);
  await sendState(page, "download", "failed");
  await fail(page, "start_job", { kind: "sessionExpired", browser: "Dia" });
  await expect(page.getByText("Your login has expired")).toBeVisible();
  await expect(page.getByText(/^Log in to the site again here, and Lectern goes on by itself\./)).toBeVisible();
  await expect(page.getByText("Failed", { exact: true })).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(async () => (await calls(page, "start_job")).length).toBe(2);
  await expectCall(page, "start_job", { link: LINK, language: "de", onEvent: CHANNEL });
  await expect(page.getByRole("heading", { name: "Transcribing your lecture" })).toBeVisible();
});

test("on a Mac, logs in inside Lectern when the Keychain was refused, then runs the job again", async ({ page }) => {
  await openApp(page, { log_in_inside: true });
  await startTranscribing(page);
  await sendState(page, "login", "failed");
  await fail(page, "start_job", { kind: "keychainDenied", browser: "Dia" });
  await expect(page.getByText(/Try again and choose Allow, or log in here\./)).toBeVisible();
  await expect(page.getByText(/cookies\.txt/)).toHaveCount(0);
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Log in inside Lectern" }).click();
  await expectCall(page, "log_in_inside", { link: LINK });
  await expect.poll(async () => (await calls(page, "start_job")).length).toBe(2);
});

test("leads to System Settings or another browser when Full Disk Access is needed", async ({ page }) => {
  await openApp(page, { open_full_disk_access_settings: null });
  await startTranscribing(page);
  await fail(page, "start_job", { kind: "needsAccess", browser: "Safari" });
  await page.getByRole("button", { name: "Open System Settings" }).click();
  await expectCall(page, "open_full_disk_access_settings");
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Choose another browser" }).click();
  await expect(page.getByRole("tab", { name: "Browser" })).toHaveAttribute("aria-selected", "true");
});

test("offers no Retry when trying again cannot help, only Back to start", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await fail(page, "start_job", { kind: "protectedStream" });
  await expect(page.getByText("This recording is protected")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to start" }).click();
  await expect(page.getByLabel("Lecture link")).toBeVisible();
});

test("says a processor too old for the speech model plainly, with no Retry", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await fail(page, "start_job", { kind: "processorTooOld" });
  await expect(page.getByText("This computer cannot transcribe")).toBeVisible();
  await expect(page.getByText("Its processor is too old to run the speech model. You can still read the transcripts you have.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Back to start" }).click();
  await expect(page.getByLabel("Lecture link")).toBeVisible();
});

test("shows a full disk whichever comes first, Rust's last state or the result", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await fail(page, "start_job", { kind: "diskFull" });
  await sendState(page, "save", "failed");
  await expect(page.getByText("Your disk is full")).toBeVisible();
  await expect(page.getByText("Not enough disk space")).toBeVisible();
});

test("shows a plain message from Rust as a sentence, even after Done", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await sendDone(page);
  await fail(page, "start_job", "the work folder could not be emptied: busy");
  await expect(page.getByText("The work folder could not be emptied: busy.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
});

test("reports an unexpected error without a message plainly", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await fail(page, "start_job", {});
  await expect(page.getByText("Something went wrong.")).toBeVisible();
});
