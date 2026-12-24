/** A lecture that did not work: why, what to do, and the ways out. The words and the buttons of
 *  each problem are checked in `tests/Problems.test.tsx`. */

import { expect, test } from "@playwright/test";

import type { JobFailure } from "../src/job/failures";
import { BROWSER_LOGIN_ON, GENERAL, LINK } from "../tests/answers";
import {
  answer,
  calls,
  expectCall,
  expectNothingCutOff,
  finishLecture,
  goBack,
  NOT_READABLE,
  openApp,
  openList,
  pauseList,
  skipLecture,
  startTranscribing,
  stop,
} from "./app";

/** The longest detail found in yt-dlp that a student can still see: YouTube asks to sign in. */
const SIGN_IN =
  "yt-dlp stopped: ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm you\u2019re not a bot. Use --cookies-from-browser or --cookies " +
  "for the authentication. See  https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp  for how to manually pass " +
  "cookies. Also see  https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies  for tips on effectively exporting " +
  "YouTube cookies";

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
  [{ kind: "folderUnusable", folder: "/Volumes/A disk with a long name/University/Second year/Transcripts" }, "Lectern cannot save your transcripts"],
  [{ kind: "toolMissing", tool: "ffmpeg" }, "Lectern is incomplete"],
  [{ kind: "processorTooOld" }, "This computer cannot transcribe"],
  [{ kind: "unreachable", filesDeleted: true }, "The lecture site cannot be reached"],
  [{ kind: "other", detail: SIGN_IN, filesDeleted: true }, "The transcription stopped"],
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

test("leads to System Settings or another browser when Full Disk Access is needed, then goes on", async ({ page }) => {
  await openApp(page, { open_full_disk_access_settings: null, browser_login: BROWSER_LOGIN_ON, choose_browser: BROWSER_LOGIN_ON });
  await startTranscribing(page);
  await pauseList(page, { kind: "needsAccess", browser: "Safari" });
  await page.getByRole("button", { name: "Open System Settings" }).click();
  await expectCall(page, "open_full_disk_access_settings");
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Use another browser" }).click();
  await expect(page.getByRole("heading", { name: "Logins" })).toBeFocused();
  await page.getByRole("combobox", { name: "Browser" }).selectOption("firefox");
  await expectCall(page, "choose_browser", { id: "firefox" });
  await goBack(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(stop(page)).toBeVisible();
});

for (const waiting of [1, 3]) {
  test(`goes on with ${waiting} waiting once a browser's login is turned on in Settings`, async ({ page }) => {
    await openList(page, waiting);
    await pauseList(page, { kind: "notLoggedInInside", browser: null });
    await expectNothingCutOff(page);
    await page.getByRole("button", { name: "The window does not work? Use a browser's login" }).click();
    await answer(page, "use_browser_login", BROWSER_LOGIN_ON);
    await page.getByRole("switch", { name: "Use a browser's login instead" }).click();
    await expect(page.getByRole("combobox", { name: "Browser" })).toBeVisible();
    await goBack(page);
    expect(await calls(page, "start_queue")).toHaveLength(1);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(stop(page)).toBeVisible();
    expect(await calls(page, "start_queue")).toHaveLength(2);
  });
}

test("says without internet only what to do, keeps every link, and goes on once it is back", async ({ page }) => {
  await openList(page, 3);
  await pauseList(page, { kind: "unreachable", filesDeleted: true });
  await expect(page.getByRole("heading", { level: 1, name: "The lecture site cannot be reached" })).toBeVisible();
  const words = "Check your internet connection, then try again. Nothing was uploaded, and the files Lectern made were deleted.";
  await expect(page.getByText(words, { exact: true })).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(stop(page)).toBeVisible();
  expect(await calls(page, "start_queue")).toHaveLength(2);
});

test("says plainly that no recording could be read at the link, and tries it again", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await skipLecture(page, NOT_READABLE);
  await expect(page.getByRole("heading", { level: 1, name: "No recording could be read at this link" })).toBeVisible();
  await expect(page.getByText(/^Check that the link opens the lecture, or try again later\. What happened: yt-dlp stopped/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Paste another link" })).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(stop(page)).toBeVisible();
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

test("keeps every link while the folder cannot be used, and leads to Settings to choose another", async ({ page }) => {
  await openList(page, 3);
  await pauseList(page, { kind: "folderUnusable", folder: GENERAL.outputFolder });
  await expect(page.getByText(/^This computer does not let Lectern write in Documents\/Lectern Transcripts\. /)).toBeVisible();
  await expect(page.getByRole("region", { name: "Next" }).getByRole("listitem")).toHaveCount(3);
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Choose another folder" }).click();
  await expect(page.getByText("Documents/Lectern Transcripts")).toBeInViewport({ ratio: 1 });
  await goBack(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(stop(page)).toBeVisible();
});

test("says where a transcript is when its folder went away before it was saved", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  const warnings = [
    "The transcript could not be saved in /Volumes/Uni/Transcripts, so Lectern keeps it in a folder of its own. It is in your lectures, where you can save a copy",
  ];
  await finishLecture(page, { folder: "~/Library/Application Support/com.lecternstudy.lectern/Transcripts", warnings });
  await expect(page.getByText(/^The transcript could not be saved in \/Volumes\/Uni\/Transcripts, .* save a copy\.$/)).toBeVisible();
  await expect(page.getByText(/Saved in Library\/Application Support\/com\.lecternstudy\.lectern\/Transcripts /)).toBeVisible();
  await expectNothingCutOff(page);
});
