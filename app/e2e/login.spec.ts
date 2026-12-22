/** The login before the first job on a site: made inside the app, or read from a browser
 *  once macOS was explained. */

import { expect, test } from "@playwright/test";

import { ASKS_FOR_KEY, LINK, NO_BROWSER_LOGIN, WILL_LOG_IN } from "../tests/answers";
import { answer, askToTranscribe, calls, expectCall, expectNothingCutOff, finish, hold, openApp } from "./app";

const PROGRESS = "Transcribing your lecture";

test("logs in inside the app with the keyboard, then starts the job by itself", async ({ page }) => {
  await openApp(page, { check_link: WILL_LOG_IN });
  await hold(page, "log_in_inside");
  await askToTranscribe(page);
  await expect(page.getByRole("heading", { name: "Log in to your lecture site" })).toBeVisible();
  await expect(page.getByText("mediaserver.unige.ch/play/311754")).toBeVisible();
  await expect(page.getByRole("button", { name: "Log in", exact: true })).toBeFocused();
  await expectNothingCutOff(page);
  await page.keyboard.press("Enter");
  await expectCall(page, "log_in_inside", { link: LINK });
  expect(await calls(page, "start_job")).toEqual([]);
  await finish(page, "log_in_inside", true);
  await expect(page.getByRole("heading", { name: PROGRESS })).toBeVisible();
});

test("starts nothing when the login window was closed, or the user left for another link", async ({ page }) => {
  await openApp(page, { check_link: WILL_LOG_IN, log_in_inside: false });
  await askToTranscribe(page);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expectCall(page, "log_in_inside", { link: LINK });
  await page.getByRole("button", { name: "Paste another link" }).click();
  await expect(page.getByLabel("Lecture link")).toHaveValue("");
  await expect(page.getByLabel("Lecture link")).toBeFocused();
  expect(await calls(page, "start_job")).toEqual([]);
});

test("leads to the browser's login when the window does not work", async ({ page }) => {
  await openApp(page, { check_link: WILL_LOG_IN });
  await askToTranscribe(page);
  await page.getByRole("button", { name: "The window does not work? Use a browser's login" }).click();
  await expect(page.getByRole("tab", { name: "Browser" })).toHaveAttribute("aria-selected", "true");
});

test("says what macOS will ask before a browser's login is read, and Continue goes on", async ({ page }) => {
  await openApp(page, { check_link: ASKS_FOR_KEY });
  await askToTranscribe(page);
  await expect(page.getByRole("heading", { name: "Your Mac will ask for permission" })).toBeVisible();
  await expect(page.getByText("Choose Always Allow, and it will not ask again.")).toBeVisible();
  await expectNothingCutOff(page);
  expect(await calls(page, "start_job")).toEqual([]);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: PROGRESS })).toBeVisible();
});

test("logs in here instead, once no browser is read any more", async ({ page }) => {
  await openApp(page, { check_link: ASKS_FOR_KEY, use_browser_login: NO_BROWSER_LOGIN, log_in_inside: true });
  await askToTranscribe(page);
  await answer(page, "check_link", WILL_LOG_IN);
  await page.getByRole("button", { name: "Log in here" }).click();
  await expectCall(page, "use_browser_login", { on: false });
  await expectCall(page, "log_in_inside", { link: LINK });
  await expect(page.getByRole("heading", { name: PROGRESS })).toBeVisible();
});
