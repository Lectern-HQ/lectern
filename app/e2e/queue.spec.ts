/** The list of lectures: one more while one runs, one that did not work, a login that lets all of
 *  them go on, the end of the list, and the app opened again. */

import { expect, test, type Page } from "@playwright/test";

import { HISTORY_ROWS, LINK } from "../tests/answers";
import {
  answer,
  calls,
  expectCall,
  expectNothingCutOff,
  finishLecture,
  lectures,
  NOT_READABLE,
  openApp,
  openList,
  pauseList,
  sendJob,
  skipLecture,
  startTranscribing,
  stop,
  teacher,
} from "./app";

/** The links in the part of the page named `name`. */
const rows = (page: Page, name: string) => page.getByRole("region", { name }).getByRole("listitem");

/** The top of the page, about the running lecture. */
const top = (page: Page) => page.locator(".status-top");

test("adds a lecture while one runs, only with its own tick, with the keyboard alone", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  const field = page.getByLabel("Another lecture link");
  await field.fill(`${LINK}/2?token=SECRET`);
  await expect(teacher(page)).not.toBeChecked();
  await field.press("Enter");
  await expect(page.getByText(/can only start if your teacher allows it/)).toBeVisible();
  expect(await calls(page, "add_to_queue")).toHaveLength(1);
  await expectNothingCutOff(page);
  await teacher(page).press("Space");
  await page.getByRole("button", { name: "Add", exact: true }).press("Enter");
  await expect(rows(page, "Next")).toHaveText(["mediaserver.unige.ch/play/311754/2"]);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await expect(top(page)).toContainText("Lecture 1 of 2");
  await expect(page.locator("body")).not.toContainText("SECRET");
  await expectNothingCutOff(page);
});

test("goes on after a lecture that did not work, and says why under it", async ({ page }) => {
  await openList(page, 4);
  await finishLecture(page);
  await skipLecture(page, { kind: "protectedStream" });
  await sendJob(page, "download", { kind: "progress", done: 186e6, total: 466e6 });
  await expect(top(page)).toContainText("Lecture 3 of 4. Downloading, 186 MB of 466 MB.");
  await expect(rows(page, "Next")).toHaveCount(1);
  await expect(rows(page, "Did not work")).toContainText("The site protects this recording against downloading.");
  await expectNothingCutOff(page);
  await page.getByRole("region", { name: "Did not work" }).getByRole("button", { name: /^Remove/ }).click();
  await expect(rows(page, "Did not work")).toHaveCount(0);
  await expect(top(page)).toContainText("Lecture 2 of 3");
});

test("names the lecture no recording could be read for, and does the ones after it", async ({ page }) => {
  await openList(page, 3);
  await finishLecture(page);
  await skipLecture(page, NOT_READABLE);
  await expect(top(page)).toContainText("Lecture 3 of 3");
  await expect(rows(page, "Did not work")).toHaveText(["mediaserver.unige.ch/play/2No recording could be read at this link."]);
  await expectNothingCutOff(page);
  await finishLecture(page);
  await expect(page.getByRole("heading", { name: "2 transcripts are ready" })).toBeVisible();
  await expect(rows(page, "Did not work")).toHaveCount(1);
  await expectNothingCutOff(page);
});

test("stops for a login, and all of them go on by themselves after it", async ({ page }) => {
  await openList(page, 4, { log_in_inside: true });
  await pauseList(page, { kind: "notLoggedInInside", browser: null });
  await expect(page.getByRole("heading", { name: "Log in to your lecture site" })).toBeVisible();
  await expect(top(page)).toContainText("You log in once, and all 4 lectures go on by themselves.");
  await expect(rows(page, "Next")).toHaveCount(4);
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(stop(page)).toBeVisible();
  expect(await calls(page, "start_queue")).toHaveLength(2);
});

test("says how many transcripts are ready, with their titles in yellow", async ({ page }) => {
  await openList(page, 2);
  const made = [1, 2].map((n) => ({ id: 100 + n, title: `Lecture ${n}`, language: "en", date: "2026-12-22", duration: 2880 }));
  await answer(page, "history_rows", [...made, ...HISTORY_ROWS]);
  await finishLecture(page);
  await finishLecture(page);
  await expect(page.getByRole("heading", { name: "2 transcripts are ready" })).toBeVisible();
  await expect(page.locator(".lectures mark")).toHaveText(["Lecture 1", "Lecture 2"]);
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Transcribe another" }).click();
  await expect(page.getByLabel("Lecture link")).toBeFocused();
  await expect(page.locator(".lectures mark")).toHaveCount(0);
});

test("starts nothing by itself when the app opens on lectures that wait", async ({ page }) => {
  await openApp(page, { watch_queue: { waiting: lectures(4), reopened: true } });
  await expect(page.getByRole("heading", { name: "4 lectures are waiting" })).toBeVisible();
  await expect(rows(page, "Next")).toHaveCount(4);
  await expectNothingCutOff(page);
  expect(await calls(page, "start_queue")).toEqual([]);
  await page.getByRole("button", { name: "Remove mediaserver.unige.ch/play/2" }).click();
  await expectCall(page, "remove_from_queue", { id: 2 });
  await expect(page.getByRole("heading", { name: "3 lectures are waiting" })).toBeVisible();
  await page.getByRole("button", { name: "Clear the list" }).click();
  await expectCall(page, "clear_queue");
  await expect(page.getByLabel("Lecture link")).toBeFocused();
});
