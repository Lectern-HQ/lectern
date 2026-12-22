/** A transcription from the first step to Done, as Rust sends its states, then the
 *  transcript it ends with. */

import { expect, test } from "@playwright/test";

import type { Measure } from "../src/job/view";
import { TRANSCRIPT } from "../tests/answers";
import { expectNothingCutOff, finish, openApp, sendDone, sendState, startTranscribing } from "./app";

/** Each step as Rust sends it while it runs, and the line the window shows for it. */
const LINES: [step: string, measure: Measure | undefined, line: string][] = [
  ["login", { kind: "login", browser: "Dia", host: "mediaserver.unige.ch" }, "Dia, mediaserver.unige.ch"],
  ["login", { kind: "waitingForLogin", browser: "Dia", seconds: 35 }, "Waiting for Dia to save your new login (up to about 35 s)"],
  ["download", { kind: "progress", done: 233e6, total: 466e6 }, "233 MB of 466 MB"],
  ["audio", { kind: "progress", done: 720, total: 6300 }, "12 of 105 min"],
  ["silence", { kind: "break", minutes: 17 }, "Break skipped, 17 min"],
  ["transcribe", { kind: "progress", done: 0.62, total: 1, minutesLeft: 2 }, "62%"],
  ["save", undefined, "Saving"],
];

test("shows each step and its line from the start to Done, then the transcript", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await expect(page.getByText(/stays awake/)).toBeVisible();
  const steps = page.getByRole("list", { name: "Steps" }).getByRole("listitem");
  await expect(steps).toHaveText([/^Checking your login/, /^Downloading/, /^Preparing audio/, /^Skipping silence/, /^Transcribing/, /^Saving/]);
  for (const [step, measure, line] of LINES) {
    await sendState(page, step, "running", measure);
    await expect(page.getByRole("list", { name: "Steps" })).toContainText(line);
    await expect(steps.filter({ hasText: "Running" })).toHaveCount(1);
  }
  await expectNothingCutOff(page);

  await sendDone(page);
  await expect(steps.filter({ hasText: "Done" })).toHaveCount(6);
  await finish(page, "start_job", TRANSCRIPT);
  await expect(page.getByRole("heading", { name: "Your transcript is ready" })).toBeVisible();
  await expect(page.getByText(/Saved as a\.txt and as subtitles \(\.srt, \.vtt\)/)).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Open transcript" }).click();
  await expect(page.getByRole("heading", { name: "Macroeconomics II, Lecture 7" })).toBeVisible();
  await expect(page.getByText("The key addition is the exchange rate.")).toBeVisible();
  await page.getByRole("button", { name: "Transcribe another lecture" }).click();
  await expect(page.getByLabel("Lecture link")).toHaveValue("");
});

test("shows the whole job's progress, and how long is left once Rust can tell", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await sendState(page, "transcribe", "running", { kind: "progress", done: 0.62, total: 1 });
  await expect(page.getByRole("progressbar", { name: "Overall progress" })).toBeVisible();
  await expect(page.getByText(/min left/)).toHaveCount(0);
  await expect(page.getByText("Working out the time left")).toBeVisible();
  await sendState(page, "transcribe", "running", { kind: "progress", done: 0.62, total: 1, minutesLeft: 2 });
  await expect(page.getByText("About 2 min left")).toBeVisible();
});

test("says what did not work after the files were saved", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await sendDone(page);
  await finish(page, "start_job", {
    ...TRANSCRIPT,
    media: "a.mp4",
    historyError: "the settings could not be saved",
    warnings: ["The recording could not be kept: the disk is full"],
  });
  await expect(page.getByText(/History may not find it after you change the output folder: the settings could not be saved\./)).toBeVisible();
  await expect(page.getByText(/The recording is kept as a\.mp4\./)).toBeVisible();
  await expect(page.getByText(/The recording could not be kept: the disk is full\./)).toBeVisible();
  await expectNothingCutOff(page);
});
