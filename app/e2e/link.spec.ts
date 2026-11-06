/** The main screen's link: Rust's check of what was pasted, the login it will use, the
 *  language, and Transcribe. */

import { expect, test } from "@playwright/test";

import { LINK, NO_LOGIN_LINK, NOT_A_LINK } from "../tests/answers";
import { CHANNEL, answer, expectCall, expectNothingCutOff, hold, openApp, refuse, startTranscribing } from "./app";

test("says text that is not a link is not one, and keeps Transcribe off", async ({ page }) => {
  await openApp(page, { check_link: NOT_A_LINK });
  const transcribe = page.getByRole("main").getByRole("button", { name: "Transcribe" });
  await expect(transcribe).toBeDisabled();
  await page.getByLabel("Lecture link").fill("lecture seven");
  await expect(page.getByRole("alert")).toHaveText("This is not a link. Paste the address from the top bar of your browser.");
  await expectCall(page, "check_link", { link: "lecture seven" });
  await expect(transcribe).toBeDisabled();
  await expectNothingCutOff(page);
});

test("gives Rust's reason for a link it refuses", async ({ page }) => {
  await openApp(page, { check_link: { kind: "unusable", problem: { kind: "refused", reason: "only https links are accepted" } } });
  await page.getByLabel("Lecture link").fill("http://mediaserver.unige.ch/play/1");
  await expect(page.getByRole("alert")).toHaveText("Only https links are accepted. Paste the address from the top bar of your browser.");
});

test("says while it checks, then when no browser has a login for the site", async ({ page }) => {
  await openApp(page);
  await hold(page, "check_link");
  await page.getByLabel("Lecture link").fill(LINK);
  await expect(page.getByText("Checking the link…")).toBeVisible();
  await answer(page, "check_link", NO_LOGIN_LINK);
  await page.getByLabel("Lecture link").fill(`${LINK}/2`);
  await expect(page.getByText("No login for mediaserver.unige.ch")).toBeVisible();
  await expect(page.getByText("The link looks fine.")).toBeVisible();
  await expectNothingCutOff(page);
});

test("stays quiet when Rust cannot check the link", async ({ page }) => {
  await openApp(page);
  await refuse(page, "check_link", "failed");
  await page.getByLabel("Lecture link").fill(LINK);
  await expect(page.getByText("Using your Dia login")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("uses the chosen browser's login, and Change leads to Settings", async ({ page }) => {
  await openApp(page);
  await expect(page.getByText("Using your Dia login")).toBeVisible();
  await page.getByLabel("Lecture link").fill(LINK);
  await expect(page.getByText("The link looks fine.")).toBeVisible();
  await page.getByRole("button", { name: "Change" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("starts the job with the link and the language chosen", async ({ page }) => {
  await openApp(page);
  await page.getByLabel("Transcript language").selectOption("fr");
  await startTranscribing(page);
  await expectCall(page, "start_job", { link: LINK, language: "fr", onEvent: CHANNEL });
  await expectNothingCutOff(page);
});
