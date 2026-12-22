/** The home page's link: Rust's check of what was pasted, the login the job will use, the
 *  teacher's permission, the language, and Transcribe. */

import { expect, test } from "@playwright/test";

import { LINK, linkWith, NOT_A_LINK } from "../tests/answers";
import { answer, calls, expectCall, expectNothingCutOff, goBack, hold, openApp, openPage, refuse, startTranscribing, teacher, transcribe } from "./app";

test("says text that is not a link is not one, and offers no Transcribe", async ({ page }) => {
  await openApp(page, { check_link: NOT_A_LINK });
  await expect(transcribe(page)).toHaveCount(0);
  const field = page.getByLabel("Lecture link");
  await field.fill("lecture seven");
  await expect(page.getByRole("alert")).toHaveText("This is not a link. Paste the address from the top bar of your browser.");
  await expectCall(page, "check_link", { link: "lecture seven" });
  await field.press("Enter");
  await expect(transcribe(page)).toHaveCount(0);
  expect(await calls(page, "add_to_queue")).toEqual([]);
  await expectNothingCutOff(page);
});

test("gives Rust's reason for a link it refuses", async ({ page }) => {
  await openApp(page, { check_link: { kind: "unusable", problem: { kind: "refused", reason: "only https links are accepted" } } });
  await page.getByLabel("Lecture link").fill("http://mediaserver.unige.ch/play/1");
  await expect(page.getByRole("alert")).toHaveText("Only https links are accepted. Paste the address from the top bar of your browser.");
});

test("says while it checks, then which login the job will use", async ({ page }) => {
  await openApp(page);
  await hold(page, "check_link");
  await page.getByLabel("Lecture link").fill(LINK);
  await expect(page.getByText("Checking the link…")).toBeVisible();
  await answer(page, "check_link", linkWith({ kind: "browserNotFound", browser: "Dia" }));
  await page.getByLabel("Lecture link").fill(`${LINK}/2`);
  await expect(page.getByText("Link looks fine. Dia has no login for mediaserver.unige.ch yet.")).toBeVisible();
  await expectNothingCutOff(page);
});

test("lets the user go on when Rust cannot check the link", async ({ page }) => {
  await openApp(page);
  await refuse(page, "check_link", "failed");
  await page.getByLabel("Lecture link").fill(LINK);
  await expect(page.getByText("Lectern could not check this link. You can still try it.")).toBeVisible();
  await expect(transcribe(page)).toBeEnabled();
});

test("starts nothing without the tick, by click or with Enter", async ({ page }) => {
  await openApp(page);
  const field = page.getByLabel("Lecture link");
  await field.fill(LINK);
  await transcribe(page).click();
  const missing = page.getByText("Lectern can only start if your teacher allows it. Tick the box to confirm.");
  await expect(missing).toBeVisible();
  await expectNothingCutOff(page);
  await field.press("Enter");
  expect(await calls(page, "add_to_queue")).toEqual([]);
  await teacher(page).press("Space");
  await expect(missing).toHaveCount(0);
  await field.fill(`${LINK}/2`);
  await expect(teacher(page)).not.toBeChecked();
  await teacher(page).check();
  await field.press("Enter");
  await expectCall(page, "add_to_queue", { link: `${LINK}/2`, language: "en", teacherAllows: true });
});

test("keeps the link and the tick while Settings shows", async ({ page }) => {
  await openApp(page);
  await page.getByLabel("Lecture link").fill(LINK);
  await teacher(page).check();
  await openPage(page, "Settings");
  await goBack(page);
  await expect(page.getByLabel("Lecture link")).toHaveValue(LINK);
  await expect(teacher(page)).toBeChecked();
});

test("clears the link with its cross, and the focus stays in the field", async ({ page }) => {
  await openApp(page);
  await page.getByLabel("Lecture link").fill(LINK);
  await page.getByRole("button", { name: "Clear the link" }).click();
  await expect(page.getByLabel("Lecture link")).toHaveValue("");
  await expect(page.getByLabel("Lecture link")).toBeFocused();
  await expect(transcribe(page)).toHaveCount(0);
});

test("starts the job with the link and the language chosen", async ({ page }) => {
  await openApp(page);
  await page.getByLabel("Lecture link").fill(LINK);
  await page.getByLabel("Spoken language").selectOption("fr");
  await startTranscribing(page);
  await expectCall(page, "add_to_queue", { link: LINK, language: "fr", teacherAllows: true });
  await expectCall(page, "start_queue");
  await expectNothingCutOff(page);
});
