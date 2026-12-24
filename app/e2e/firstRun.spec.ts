/** The first run: the welcome, the speech model's download, the home page, with the mouse and
 *  with the keyboard alone, and looking at no browser. */

import { expect, test } from "@playwright/test";

import { MODELS_BEGUN, MODELS_INSTALLED, MODELS_NEW, OLD_PROCESSOR, onOldProcessor } from "../tests/answers";
import { calls, CHANNEL, expectCall, expectNothingCutOff, finish, openApp, sendProgress } from "./app";

test("goes from the welcome to the home page", async ({ page }) => {
  await openApp(page, { model_status: MODELS_NEW });
  await expect(page.getByRole("heading", { name: "Turn a recorded lecture into text" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Lectern" })).toBeVisible();
  await expect(page.getByRole("banner")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue" })).toBeInViewport({ ratio: 1 });
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await expectCall(page, "install_models", { onProgress: CHANNEL });
  await sendProgress(page, { done: 640_000_000, total: 1_625_000_000, minutesLeft: 4 });
  await expect(page.getByText("640 MB of 1.6 GB, about 4 min left")).toBeVisible();
  await expectNothingCutOff(page);
  for (const command of ["browser_login", "site_logins"]) expect(await calls(page, command)).toEqual([]);
  await finish(page, "install_models", MODELS_INSTALLED);
  await expect(page.getByLabel("Lecture link")).toBeVisible();
});

test("works with the keyboard alone", async ({ page }) => {
  await openApp(page, { model_status: MODELS_NEW });
  await expect(page.getByRole("main")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Continue" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Getting Lectern ready" })).toBeVisible();
  await expect(page.getByRole("main")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Pause" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expectCall(page, "cancel_job");
});

for (const [when, status] of [["on the first run", MODELS_NEW], ["on an interrupted download", MODELS_BEGUN]] as const) {
  test(`says ${when} that the computer cannot transcribe, and downloads nothing`, async ({ page }) => {
    await openApp(page, { model_status: onOldProcessor(status) });
    await expect(page.getByRole("alert")).toHaveText(OLD_PROCESSOR.title + OLD_PROCESSOR.body);
    await expectNothingCutOff(page);
    await expect(page.getByRole("main")).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button")).toHaveCount(0);
    expect(await calls(page, "install_models")).toEqual([]);
  });
}

test("is skipped by someone who has the model", async ({ page }) => {
  await openApp(page);
  await expect(page.getByLabel("Lecture link")).toBeVisible();
  expect(await calls(page, "install_models")).toEqual([]);
});
