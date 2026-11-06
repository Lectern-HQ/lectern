/** The question before each download: does the teacher allow it? */

import { expect, test } from "@playwright/test";

import { LINK } from "../tests/answers";
import { calls, expectNothingCutOff, openApp } from "./app";

test("asks before a download, and a refusal downloads nothing until the link changes", async ({ page }) => {
  await openApp(page);
  await page.getByLabel("Lecture link").fill(LINK);
  await page.getByRole("main").getByRole("button", { name: "Transcribe" }).click();
  await expect(page.getByRole("alertdialog", { name: "Does your teacher allow downloads?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "It is allowed" })).toBeFocused();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "It is not allowed" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByText("Downloads are turned off for this lecture")).toBeVisible();
  await expect(page.getByText("Lectern did not download it.")).toBeVisible();
  await expect(page.getByRole("main").getByRole("button", { name: "Transcribe" })).toBeDisabled();
  expect(await calls(page, "start_job")).toEqual([]);
  await expectNothingCutOff(page);
  await page.getByLabel("Lecture link").fill(`${LINK}/2`);
  await expect(page.getByText("Downloads are turned off for this lecture")).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("button", { name: "Transcribe" })).toBeEnabled();
});

test("goes back to an empty link with Back to start", async ({ page }) => {
  await openApp(page);
  await page.getByLabel("Lecture link").fill(LINK);
  await page.getByRole("main").getByRole("button", { name: "Transcribe" }).click();
  await page.getByRole("button", { name: "It is not allowed" }).click();
  await page.getByRole("button", { name: "Back to start" }).click();
  await expect(page.getByLabel("Lecture link")).toHaveValue("");
});
