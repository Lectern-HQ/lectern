/** Stopping: the question first, then Rust stops the one lecture, or the list. */

import { expect, test } from "@playwright/test";

import { calls, expectCall, expectNothingCutOff, openApp, openList, startTranscribing, stop } from "./app";

test("asks before stopping, keeps going, then stops through Rust and can start again", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await stop(page).click();
  await expect(page.getByRole("alertdialog", { name: "Stop this transcription?" })).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Keep going" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  await stop(page).click();
  await page.getByRole("button", { name: "Stop and discard" }).click();
  await expectCall(page, "stop_lecture", { id: 1 });
  await expect(page.getByRole("heading", { name: "Transcription cancelled" })).toBeVisible();
  await expect(page.getByText("You stopped it. The files Lectern made were deleted.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Start again" }).click();
  await expect(stop(page)).toBeVisible();
});

test("stops this lecture alone and goes on, or all of them", async ({ page }) => {
  await openList(page, 4);
  const next = page.getByRole("region", { name: "Next" }).getByRole("listitem");
  await expect(next).toHaveCount(3);
  await stop(page).click();
  const dialog = page.getByRole("alertdialog", { name: "Stop this transcription?" });
  await expect(dialog).toContainText("The 3 lectures waiting can still go on.");
  await expect(dialog.getByRole("heading")).toHaveCSS("font-size", "19px");
  await expect(dialog.getByRole("button")).toHaveText(["Keep going", "Stop all 4", "Stop this one"]);
  await expectNothingCutOff(page);
  await dialog.getByRole("button", { name: "Stop this one" }).click();
  await expectCall(page, "stop_lecture", { id: 1 });
  await expect(next).toHaveCount(2);
  expect(await calls(page, "cancel_job")).toEqual([]);

  await stop(page).click();
  await dialog.getByRole("button", { name: "Stop all 3" }).click();
  await expectCall(page, "cancel_job");
  await expect(page.getByRole("heading", { name: "3 lectures are waiting" })).toBeVisible();
  await expect(next).toHaveCount(3);
  await expectNothingCutOff(page);
});
