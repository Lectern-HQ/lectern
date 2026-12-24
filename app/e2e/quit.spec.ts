/** Quitting (Cmd+Q, which Rust reports) while a transcription runs, and when nothing runs. */

import { expect, test } from "@playwright/test";

import { CHANNEL, calls, expectCall, expectNothingCutOff, openApp, openList, sendQuitRequest, startTranscribing } from "./app";

test("asks before quitting while a transcription runs, and keeps going by default", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await expectCall(page, "watch_quit", { onRequest: CHANNEL });
  await sendQuitRequest(page);
  const dialog = page.getByRole("alertdialog", { name: "Stop the transcription and quit?" });
  await expect(dialog.getByText(/delete the files it made so far\. It keeps the link/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Keep going" })).toBeFocused();
  await expect(dialog.getByRole("heading")).toHaveCSS("font-size", "19px");
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Keep going" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await calls(page, "quit_app")).toEqual([]);
  await sendQuitRequest(page);
  await page.getByRole("button", { name: "Quit" }).click();
  await expectCall(page, "quit_app");
});

test("says that a quit keeps every link of the list", async ({ page }) => {
  await openList(page, 4);
  await sendQuitRequest(page);
  await expect(page.getByRole("alertdialog")).toContainText("It keeps all 4 links, so you can go on next time you open it.");
  await expectNothingCutOff(page);
});

test("quits without asking when nothing runs", async ({ page }) => {
  await openApp(page);
  await expect(page.getByLabel("Lecture link")).toBeVisible();
  await sendQuitRequest(page);
  await expectCall(page, "quit_app");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});
