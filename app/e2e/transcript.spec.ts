/** The transcript screen: the text with its times and the break, search, Copy all, Save a
 *  copy through Rust and Show in Finder. */

import { expect, test, type Page } from "@playwright/test";

import { TRANSCRIPT } from "../tests/answers";
import { answer, calls, expectCall, expectNothingCutOff, goBack, openApp, refuse } from "./app";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

/** A transcript as long as a 4 hour lecture's. */
const LONG = {
  ...TRANSCRIPT,
  passages: Array.from({ length: 800 }, (_, i) => ({
    kind: "paragraph",
    start: i,
    clock: "3:59:59",
    text: `Part ${i}. ${"The rate moves. ".repeat(18)}`,
  })),
};

/** The search's button, then its field. */
async function openSearch(page: Page) {
  await page.getByRole("button", { name: "Search", exact: true }).click();
  return page.getByLabel("Search this transcript");
}

/** Opens the newest transcript from Recent on the main screen. */
async function openTranscript(page: Page, answers: Record<string, unknown> = {}) {
  await openApp(page, { export_transcript: "~/Downloads/a.srt", show_transcript: null, ...answers });
  await page.getByRole("region", { name: "Recent" }).getByRole("button", { name: /Macroeconomics II/ }).click();
  await expect(page.getByRole("heading", { name: "Macroeconomics II, Lecture 7" })).toBeVisible();
}

test("shows the title, the day, the language, the length and the text with its times", async ({ page }) => {
  await openTranscript(page);
  await expect(page.getByText("English, 13 Oct 2026, 1h 45min. Show in Finder")).toBeVisible();
  await expect(page.getByText("0:38:41")).toBeVisible();
  await expect(page.getByRole("separator")).toHaveText("Break skipped, 17 min");
  await expectNothingCutOff(page);
  await goBack(page);
  await expect(page.getByLabel("Lecture link")).toBeVisible();
});

test("finds a phrase in any case and steps through the matches both ways", async ({ page }) => {
  await openTranscript(page);
  const search = await openSearch(page);
  await expect(search).toBeFocused();
  await search.fill("exchange rate");
  await expect(page.getByText("1 of 3")).toBeVisible();
  await expect(page.locator("mark")).toHaveCount(3);
  await page.getByRole("button", { name: "Next match" }).click();
  await expect(page.locator("mark.cur")).toHaveText("Exchange Rate");
  await search.press("Enter");
  await expect(page.getByText("3 of 3")).toBeVisible();
  await search.press("Shift+Enter");
  await expect(page.getByText("2 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Previous match" }).click();
  await expect(page.getByText("1 of 3")).toBeVisible();
  await search.fill("Keynes");
  await expect(page.getByText("No match")).toBeVisible();
  await expectNothingCutOff(page);
  await search.press("Escape");
  await expect(search).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Search", exact: true })).toBeFocused();
});

test("keeps the search in reach in a 4 hour lecture, whole with a count in the thousands", async ({ page }) => {
  await openTranscript(page, { open_history: LONG });
  const search = await openSearch(page);
  await search.fill("rate");
  await expect(page.getByText("1 of 14400")).toBeVisible();
  await search.press("Shift+Enter");
  await expect(page.getByText("14400 of 14400")).toBeInViewport();
  await expect(page.locator("mark.cur")).toBeInViewport();
  await expect(page.getByRole("button", { name: "Next match" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Lectures" })).toBeInViewport({ ratio: 1 });
  expect((await search.boundingBox())?.width).toBeGreaterThan(40);
  await expectNothingCutOff(page);
});

for (const [platform, held] of [
  ["macos", "Meta"],
  ["windows", "Control"],
] as const) {
  test(`searches with the keyboard alone on ${platform}`, async ({ page }) => {
    await openTranscript(page, { platform });
    await page.keyboard.press(`${held}+f`);
    const search = page.getByLabel("Search this transcript");
    await expect(search).toBeFocused();
    await page.keyboard.type("exchange rate");
    await expect(page.getByText("1 of 3")).toBeVisible();
    await page.keyboard.press(`${held}+g`);
    await expect(page.getByText("2 of 3")).toBeVisible();
    await page.keyboard.press(`${held}+Shift+g`);
    await expect(page.getByText("1 of 3")).toBeVisible();
    await page.getByRole("button", { name: "Next match" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("2 of 3")).toBeVisible();
    await page.keyboard.press(`${held}+f`);
    await page.keyboard.type("key");
    await expect(search).toHaveValue("key");
    await expect(page.getByText("1 of 1")).toBeVisible();
  });
}

test("copies the whole transcript as the .txt has it, and says when it cannot", async ({ page }) => {
  await openTranscript(page);
  await page.getByRole("button", { name: "Copy all" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Copied the whole transcript.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(TRANSCRIPT.text);
  await page.evaluate(() => (navigator.clipboard.writeText = () => Promise.reject(new Error("denied"))));
  await page.getByRole("button", { name: "Copied" }).click();
  await expect(page.getByRole("alert")).toHaveText("The transcript could not be copied.");
});

test("saves a copy through Rust in the format picked, and says why it could not", async ({ page }) => {
  await openTranscript(page);
  await page.getByRole("button", { name: "Save a copy" }).click();
  const menu = page.getByRole("menu", { name: "Save a copy as" });
  await expect(menu.getByRole("menuitem")).toHaveText(["Plain text.txt", "Subtitles.srt", "Web subtitles.vtt"]);
  await expectNothingCutOff(page);
  await menu.getByRole("menuitem", { name: /\.srt/ }).click();
  await expectCall(page, "export_transcript", { format: "srt", id: 7 });
  await expect(page.getByText("Copy saved to Downloads/a.srt")).toBeVisible();
  await refuse(page, "export_transcript", "the file could not be saved: the disk is full");
  await page.getByRole("button", { name: "Save a copy" }).click();
  await page.getByRole("menuitem", { name: /\.vtt/ }).click();
  await expect(page.getByRole("alert")).toHaveText("The file could not be saved: the disk is full.");
});

test("saves a copy with the keyboard alone, and Escape leaves the menu with nothing done", async ({ page }) => {
  await openTranscript(page);
  const button = page.getByRole("button", { name: "Save a copy" });
  await button.press("Enter");
  await expect(page.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(button).toBeFocused();
  expect(await calls(page, "export_transcript")).toEqual([]);
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expectCall(page, "export_transcript", { format: "srt", id: 7 });
  await expect(button).toBeFocused();
});

test("says nothing when the save dialog is closed", async ({ page }) => {
  await openTranscript(page);
  await answer(page, "export_transcript", null);
  await page.getByRole("button", { name: "Save a copy" }).click();
  await page.getByRole("menuitem", { name: /\.txt/ }).click();
  await expectCall(page, "export_transcript", { format: "txt", id: 7 });
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("asks Rust to show the transcript in the Finder, and says why if it cannot", async ({ page }) => {
  await openTranscript(page);
  await page.getByRole("button", { name: "Show in Finder" }).click();
  await expectCall(page, "show_transcript", { id: 7 });
  await expect(page.locator(".toast")).toHaveCount(0);
  await refuse(page, "show_transcript", "this transcript's files can no longer be found");
  await page.getByRole("button", { name: "Show in Finder" }).click();
  await expect(page.getByRole("alert")).toHaveText("This transcript's files can no longer be found.");
});
