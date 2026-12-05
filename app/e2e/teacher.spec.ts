/** The question before each download: does the teacher allow it? */

import { expect, type Page, test } from "@playwright/test";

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

for (const [how, close] of [
  ["Escape", (page: Page) => page.keyboard.press("Escape")],
  ["the close button", (page: Page) => page.getByRole("button", { name: "Close" }).click()],
] as const) {
  test(`cancels with ${how}: nothing starts, nothing is recorded, focus goes back`, async ({ page }) => {
    await openApp(page);
    await page.getByLabel("Lecture link").fill(LINK);
    const transcribe = page.getByRole("main").getByRole("button", { name: "Transcribe" });
    await transcribe.click();
    await expect(page.getByRole("alertdialog", { name: "Does your teacher allow downloads?" })).toBeVisible();
    await close(page);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(transcribe).toBeFocused();
    await expect(transcribe).toBeEnabled();
    await expect(page.getByText("Downloads are turned off for this lecture")).toHaveCount(0);
    expect(await calls(page, "start_job")).toEqual([]);
    await transcribe.click();
    await expect(page.getByRole("alertdialog", { name: "Does your teacher allow downloads?" })).toBeVisible();
  });
}
