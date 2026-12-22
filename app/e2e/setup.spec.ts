/** The speech model's download for someone who is not new: progress, pause and resume,
 *  failures, quitting while it runs, opening on one that was interrupted, and a job that finds
 *  the model missing. */

import { expect, test, type Page } from "@playwright/test";

import { MODELS_BEGUN, MODELS_INSTALLED, MODELS_MISSING } from "../tests/answers";
import {
  answer,
  calls,
  CHANNEL,
  expectCall,
  expectNothingCutOff,
  fail,
  finish,
  openApp,
  pauseList,
  sendProgress,
  sendQuitRequest,
  startTranscribing,
  stop,
} from "./app";

/** Opens the app with the model missing, starts the download and brings it to 640 MB, which
 *  is then on the disk. */
async function startDownload(page: Page) {
  await openApp(page, { model_status: MODELS_MISSING });
  await expect(page.getByRole("heading", { name: "The speech model is missing" })).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Download, 1.6 GB" }).click();
  await expectCall(page, "install_models", { onProgress: CHANNEL });
  await sendProgress(page, { done: 640_000_000, total: 1_625_000_000, minutesLeft: null });
  await answer(page, "model_status", MODELS_BEGUN);
}

test("pauses through Rust, then resumes where it stopped", async ({ page }) => {
  await startDownload(page);
  await page.getByRole("button", { name: "Pause" }).click();
  await expectCall(page, "cancel_job");
  await fail(page, "install_models", { kind: "cancelled" });
  await expect(page.getByText("Paused at 640 MB of 1.6 GB")).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Getting Lectern ready" })).toHaveAttribute("aria-valuenow", "39");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  expect(await calls(page, "install_models")).toHaveLength(2);
});

test("is paused when Lectern opens on a download that was interrupted", async ({ page }) => {
  await openApp(page, { model_status: MODELS_BEGUN });
  await expect(page.getByText("Paused at 640 MB of 1.6 GB")).toBeVisible();
  expect(await calls(page, "install_models")).toEqual([]);
});

test("says why the download failed and where it stopped, and tries again", async ({ page }) => {
  await startDownload(page);
  await fail(page, "install_models", { kind: "modelDownloadFailed", detail: "the connection timed out" });
  await expect(page.getByRole("alert")).toContainText("The speech model could not be downloaded");
  await expect(page.getByRole("alert")).toContainText("Stopped at 640 MB of 1.6 GB. Check your internet connection.");
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("says how much space the model needs and how much there is", async ({ page }) => {
  await startDownload(page);
  await fail(page, "install_models", { kind: "notEnoughSpace", neededBytes: 1_881_000_000, freeBytes: 1_100_000_000 });
  await expect(page.getByRole("alert")).toContainText(
    "The speech model needs 1.9 GB free, and Lectern found 1.1 GB. Free some space, then try again.",
  );
  await expectNothingCutOff(page);
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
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

test("downloads the model again when a job finds it missing, then goes on with its lecture", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await answer(page, "model_status", MODELS_MISSING);
  await pauseList(page, { kind: "modelMissing" });
  await expect(page.getByRole("heading", { name: "The speech model is missing" })).toBeVisible();
  await page.getByRole("button", { name: "Download, 1.6 GB" }).click();
  await answer(page, "model_status", MODELS_INSTALLED);
  await finish(page, "install_models", MODELS_INSTALLED);
  await expect(page.getByRole("heading", { name: "1 lecture is waiting" })).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Go on" }).click();
  await expect(stop(page)).toBeVisible();
});
