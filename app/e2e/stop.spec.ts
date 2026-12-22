/** Stopping a transcription: the question first, then Rust stops the job. */

import { expect, test } from "@playwright/test";

import { expectCall, expectNothingCutOff, fail, openApp, sendState, startTranscribing } from "./app";

test("asks before stopping, keeps going, then stops through Rust and says so", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("alertdialog", { name: "Stop this transcription?" })).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Keep going" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  await page.getByRole("button", { name: "Stop" }).click();
  await page.getByRole("button", { name: "Stop and discard" }).click();
  await expectCall(page, "cancel_job");
  await sendState(page, "transcribe", "cancelled");
  await fail(page, "start_job", { kind: "cancelled" });
  const notice = page.getByRole("status");
  await expect(notice.getByText("Transcription cancelled")).toBeVisible();
  await expect(notice.getByText("You stopped it. The files Lectern made were deleted.")).toBeVisible();
  await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expectNothingCutOff(page);
});
