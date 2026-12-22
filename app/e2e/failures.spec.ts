/** A lecture that did not work: why, what to do, and the ways out. The words and the buttons of
 *  each problem are checked in `tests/Problems.test.tsx`. */

import { expect, test } from "@playwright/test";

import type { JobFailure } from "../src/job/failures";
import { LINK } from "../tests/answers";
import { calls, expectCall, expectNothingCutOff, openApp, pauseList, skipLecture, startTranscribing, stop } from "./app";

/** Problems that stop the list, those with the longest words among them, and their titles. */
const STOPS: [JobFailure, string][] = [
  [
    { kind: "notLoggedIn", host: "mediaserver.unige.ch", browser: "Arc", unreadable: ["Firefox"], needsAccess: ["Safari"] },
    "Log in to your lecture site",
  ],
  [{ kind: "needsAccess", browser: "Safari" }, "Lectern cannot read Safari"],
  [{ kind: "browserOpen", browser: "Microsoft Edge" }, "Close Microsoft Edge first"],
  [{ kind: "appBound", browser: "Google Chrome" }, "Google Chrome keeps its login to itself"],
  [{ kind: "keychainDenied", browser: "Dia" }, "Lectern could not read your login"],
  [{ kind: "sessionExpired", browser: "Dia" }, "Your login has expired"],
  [{ kind: "notEnoughSpace", neededBytes: 2e9, freeBytes: 1e9 }, "Not enough free disk space"],
  [{ kind: "toolMissing", tool: "ffmpeg" }, "Lectern is incomplete"],
  [{ kind: "processorTooOld" }, "This computer cannot transcribe"],
  [{ kind: "other", detail: "the site answered with an error (500)", filesDeleted: true }, "The transcription stopped"],
];

test("shows why each problem stopped the lecture, with nothing cut off", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  for (const [failure, title] of STOPS) {
    await pauseList(page, failure);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByLabel("Lecture link")).toHaveCount(0);
    await expectNothingCutOff(page);
  }
});

test("tries the same lecture again, with its language", async ({ page }) => {
  await openApp(page);
  await page.getByLabel("Lecture link").fill(LINK);
  await page.getByLabel("Spoken language").selectOption("de");
  await startTranscribing(page);
  await pauseList(page, { kind: "sessionExpired", browser: "Dia" });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(stop(page)).toBeVisible();
  expect(await calls(page, "start_queue")).toHaveLength(2);
  expect(await calls(page, "add_to_queue")).toEqual([{ link: LINK, language: "de", teacherAllows: true }]);
});

test("logs in inside Lectern when the Keychain was refused, then goes on by itself", async ({ page }) => {
  await openApp(page, { log_in_inside: true });
  await startTranscribing(page);
  await pauseList(page, { kind: "keychainDenied", browser: "Dia" });
  await page.getByRole("button", { name: "Log in here" }).click();
  await expectCall(page, "log_in_inside", { link: LINK });
  await expect(stop(page)).toBeVisible();
});

test("leads to System Settings or another browser when Full Disk Access is needed", async ({ page }) => {
  await openApp(page, { open_full_disk_access_settings: null });
  await startTranscribing(page);
  await pauseList(page, { kind: "needsAccess", browser: "Safari" });
  await page.getByRole("button", { name: "Open System Settings" }).click();
  await expectCall(page, "open_full_disk_access_settings");
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Use another browser" }).click();
  await expect(page.getByRole("heading", { name: "Logins" })).toBeFocused();
});

test("offers only another link when trying again cannot help", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await skipLecture(page, { kind: "protectedStream" });
  await expect(page.getByText("This recording is protected")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Paste another link" }).click();
  await expect(page.getByLabel("Lecture link")).toBeFocused();
});

test("says a processor too old for the speech model plainly, with no Try again", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await pauseList(page, { kind: "processorTooOld" });
  await expect(page.getByRole("heading", { name: "This computer cannot transcribe" })).toBeVisible();
  await expect(page.getByText("Its processor is too old to run the speech model.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expectNothingCutOff(page);
});
