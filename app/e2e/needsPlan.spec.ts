/** The main screen when no plan covers a lecture: the free lectures left, used up, a plan
 *  that ended, the Keychain, and a job Rust refuses. */

import { expect, test, type Page } from "@playwright/test";

import { ALL_FREE_LEFT, FREE_USED, LINK, NO_KEYCHAIN, NO_PLAN, plan, PLAN_ENDED } from "../tests/answers";
import { answer, calls, expectNothingCutOff, goBack, openApp, pauseList, refuse, teacher, transcribe } from "./app";

/** The main screen with the link pasted and Rust's licence `licence`; returns the main area. */
async function withLink(page: Page, licence = NO_PLAN) {
  await openApp(page, { licence_status: licence });
  await page.getByLabel("Lecture link").fill(LINK);
  await teacher(page).check();
  return page.getByRole("main");
}

test("says how many free lectures are left beside Transcribe", async ({ page }) => {
  const main = await withLink(page);
  await expect(main.getByText("2 of 3 free lectures left")).toBeVisible();
  await expect(main.getByRole("button", { name: "See plans" })).toHaveCount(0);
});

test("says nothing about free lectures before the first one, or with a plan", async ({ page }) => {
  let main = await withLink(page, ALL_FREE_LEFT);
  await expect(main.getByRole("button", { name: "Transcribe" })).toBeEnabled();
  await expect(main.getByText(/free lectures left/)).toHaveCount(0);
  main = await withLink(page, { ...NO_PLAN, freeLeft: 0, plan: plan() });
  await expect(main.getByRole("button", { name: "Transcribe" })).toBeEnabled();
  await expect(main.getByText(/free lectures left/)).toHaveCount(0);
});

test("shows the way to a plan instead of a job when the free lectures are used", async ({ page }) => {
  const main = await withLink(page, FREE_USED);
  await expect(main.getByText(/0 of 3 free lectures left/)).toBeVisible();
  await transcribe(page).click();
  await expect(main.getByText("Your 3 free lectures are used")).toBeVisible();
  await expect(main.getByText("mediaserver.unige.ch/play/311754")).toBeVisible();
  await expect(main.getByRole("button", { name: "See plans" })).toBeFocused();
  expect(await calls(page, "add_to_queue")).toEqual([]);
  await expectNothingCutOff(page);
  await main.getByRole("button", { name: "I have a key" }).click();
  const field = page.getByLabel("Already bought? Paste your key");
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport({ ratio: 1 });
  await goBack(page);
  await expect(page.getByLabel("Lecture link")).toHaveValue(LINK);
});

test("says when the plan ended, and See plans leads to the plans", async ({ page }) => {
  const main = await withLink(page, PLAN_ENDED);
  await transcribe(page).click();
  await expect(main.getByText("Your plan ended on 19 March 2027")).toBeVisible();
  await expectNothingCutOff(page);
  await main.getByRole("button", { name: "See plans" }).click();
  await expect(page.getByRole("heading", { name: "Choose a plan" })).toBeVisible();
});

test("says Lectern needs the Keychain, and Try again asks Rust again", async ({ page }) => {
  const main = await withLink(page, NO_KEYCHAIN);
  await expect(transcribe(page)).toBeDisabled();
  await expect(main.getByText("Lectern needs access to the Keychain")).toBeVisible();
  await expectNothingCutOff(page);
  await answer(page, "licence_status", NO_PLAN);
  await answer(page, "renew_licence", NO_PLAN);
  await main.getByRole("button", { name: "Try again" }).click();
  await expect(main.getByText("Lectern needs access to the Keychain")).toHaveCount(0);
  await expect(main.getByLabel("Lecture link")).toBeFocused();
});

test("gives the real reason when Rust refuses a job: the plan ended", async ({ page }) => {
  await withLink(page, { ...NO_PLAN, plan: plan() });
  await answer(page, "licence_status", PLAN_ENDED);
  await transcribe(page).click();
  await pauseList(page, { kind: "noPlan" });
  await expect(page.getByText("Your plan ended on 19 March 2027")).toBeVisible();
  await expect(page.getByText(/free lectures are used/)).toHaveCount(0);
});

test("says no plan covers the lecture when the licence cannot be read again", async ({ page }) => {
  await withLink(page);
  await transcribe(page).click();
  await refuse(page, "licence_status", "the settings could not be read");
  await pauseList(page, { kind: "noPlan" });
  await expect(page.getByText("No plan covers this lecture")).toBeVisible();
  expect((await calls(page, "start_queue")).length).toBe(1);
});
