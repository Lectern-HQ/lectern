/** A transcription from the first step to the transcript, as Rust sends its states. */

import { expect, test } from "@playwright/test";

import type { Measure } from "../src/job/view";
import { expectNothingCutOff, finishLecture, goBack, openApp, sendJob, startTranscribing } from "./app";

/** Each step as Rust sends it while it runs, with the percent and the words the page shows. */
const STAGES: [step: string, measure: Measure | undefined, strong: string, line: string][] = [
  ["login", { kind: "login", browser: "Dia", host: "mediaserver.unige.ch" }, "1%", "Checking your login"],
  ["download", { kind: "progress", done: 212e6, total: 466e6 }, "9%", "Downloading, 212 MB of 466 MB."],
  ["audio", { kind: "progress", done: 2100, total: 6300 }, "18%", "Preparing audio"],
  ["silence", { kind: "break", minutes: 17 }, "21%", "Skipping silence and the break"],
  ["transcribe", { kind: "findingSpeech" }, "22%, working out the time left", "Transcribing."],
  ["transcribe", { kind: "progress", done: 0.27, total: 1, minutesLeft: 6 }, "42%, about 6 min left", "Transcribing."],
  ["save", undefined, "98%", "Saving"],
];

test("shows each step from the start to the transcript", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  const top = page.locator(".status-top");
  for (const [step, measure, strong, line] of STAGES) {
    await sendJob(page, step, measure);
    await expect(top).toContainText(strong);
    await expect(top).toContainText(line);
    await expect(top).toContainText("Your computer stays awake, and you can keep using it.");
    await expectNothingCutOff(page);
  }
  await expect(page.getByLabel("Another lecture link")).toBeVisible();

  await finishLecture(page, { title: "Macroeconomics II, Lecture 7", historyId: 7 });
  await expect(page.locator(".status-top").getByText("Your transcript is ready")).toBeVisible();
  await expect(page.getByText("Saved in Documents/Lectern as text and subtitles.")).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Read it" }).click();
  await expect(page.getByRole("heading", { name: "Macroeconomics II, Lecture 7" })).toBeVisible();
  await expect(page.getByText("The key addition is the exchange rate.")).toBeVisible();
  await goBack(page);
  await expect(page.getByLabel("Lecture link")).toHaveValue("");
});

test("says what did not work after the files were saved", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await finishLecture(page, { warnings: ["the recording could not be kept: the disk is full"] });
  await expect(page.getByRole("alert")).toHaveText("The recording could not be kept: the disk is full.");
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Transcribe another" }).click();
  await expect(page.getByLabel("Lecture link")).toBeFocused();
});

test("fills the title at once when the user asked for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openApp(page);
  await startTranscribing(page);
  await sendJob(page, "transcribe", { kind: "progress", done: 0.5, total: 1 });
  const moving = await page.locator(".status-top").evaluate((top) => top.getAnimations({ subtree: true }).length);
  expect(moving).toBe(0);
});
