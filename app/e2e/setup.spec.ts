/** The speech model download outside the first run: progress, pause and resume, failures
 *  with Retry, quitting while it runs, and a job that finds the model missing. */

import { expect, test, type Page } from "@playwright/test";

import { LINK, MODELS_INSTALLED, MODELS_MISSING } from "../tests/answers";
import {
  answer,
  calls,
  CHANNEL,
  expectCall,
  expectNothingCutOff,
  fail,
  finish,
  openApp,
  refuse,
  sendProgress,
  sendQuitRequest,
} from "./app";

/** Opens the app with the model missing and starts the download. */
async function startDownload(page: Page) {
  await openApp(page, { model_status: MODELS_MISSING });
  await expect(page.getByRole("heading", { name: "The speech model is missing" })).toBeVisible();
  await page.getByRole("button", { name: "Download" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expectCall(page, "install_models", { onProgress: CHANNEL });
}

test("says the model is missing with its size and the free space", async ({ page }) => {
  await openApp(page, { model_status: MODELS_MISSING });
  await expect(page.getByRole("alert")).toContainText("The speech model is not installed yet. Download it to keep transcribing.");
  const sizes = page.getByRole("region", { name: "Speech model" });
  await expect(sizes).toContainText("Not downloaded");
  await expect(sizes).toContainText("Download size1.6 GB");
  await expect(sizes).toContainText("Free disk space50 GB");
  await expect(page.getByText(/Step \d of/)).toHaveCount(0);
  await expectNothingCutOff(page);
});

test("shows progress and the time left, then Installed and Continue to the main screen", async ({ page }) => {
  await startDownload(page);
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  await sendProgress(page, { done: 812_500_000, total: 1_625_000_000, minutesLeft: 3 });
  await expect(page.getByRole("progressbar", { name: "Speech model" })).toHaveAttribute("aria-valuenow", "50");
  await expect(page.getByText("813 MB of 1.6 GB")).toBeVisible();
  await expect(page.getByText("About 3 min left")).toBeVisible();
  await expectNothingCutOff(page);
  await finish(page, "install_models", MODELS_INSTALLED);
  await expect(page.getByText("Installed")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Lecture link")).toBeVisible();
});

test("pauses through Rust, then resumes where it stopped", async ({ page }) => {
  await startDownload(page);
  await sendProgress(page, { done: 100_000_000, total: 1_625_000_000, minutesLeft: null });
  await page.getByRole("button", { name: "Pause" }).click();
  await expectCall(page, "cancel_job");
  await fail(page, "install_models", { kind: "cancelled" });
  await expect(page.getByText("Paused. Lectern continues where it stopped.")).toBeVisible();
  await expect(page.getByText("6%")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Resume download" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  expect(await calls(page, "install_models")).toHaveLength(2);
});

test("says why the download failed, where it stopped, and offers Retry", async ({ page }) => {
  await startDownload(page);
  await sendProgress(page, { done: 630_000_000, total: 1_625_000_000, minutesLeft: null });
  await fail(page, "install_models", { kind: "modelDownloadFailed", detail: "the connection timed out" });
  await expect(page.getByRole("alert")).toContainText("The speech model could not be downloaded");
  await expect(page.getByRole("alert")).toContainText("What happened: the connection timed out.");
  await expect(page.getByText("Stopped at 630 MB of 1.6 GB")).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("says how much space the download needs and how much there is", async ({ page }) => {
  await startDownload(page);
  await fail(page, "install_models", { kind: "notEnoughSpace", neededBytes: 1_881_000_000, freeBytes: 900_000_000 });
  await expect(page.getByRole("alert")).toContainText("Lectern needs 1.9 GB free and found 900 MB. Free some space, then try again.");
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
});

test("asks before quitting during the download, saying what is kept", async ({ page }) => {
  await startDownload(page);
  await sendQuitRequest(page);
  await expect(page.getByRole("alertdialog", { name: "Stop the download and quit?" })).toBeVisible();
  await expect(page.getByText(/What was downloaded is kept/)).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Quit" }).click();
  await expectCall(page, "quit_app");
});

test("shows the download again when a job finds the model missing", async ({ page }) => {
  await openApp(page);
  await refuse(page, "start_job", { kind: "modelMissing" });
  await page.getByLabel("Lecture link").fill(LINK);
  await page.getByRole("main").getByRole("button", { name: "Transcribe" }).click();
  await page.getByRole("button", { name: "It is allowed" }).click();
  await expect(page.getByRole("alert")).toContainText("Download it again to keep transcribing.");
  await answer(page, "model_status", MODELS_MISSING);
  await page.getByRole("button", { name: "Back to start" }).click();
  await expect(page.getByRole("heading", { name: "The speech model is missing" })).toBeVisible();
});
