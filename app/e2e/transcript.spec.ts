/** The transcript screen: the text with its times and the break, search, Copy all, Save a
 *  copy through Rust and Show in Finder. */

import { expect, test, type Page } from "@playwright/test";

import { TRANSCRIPT } from "../tests/answers";
import { answer, calls, expectCall, expectNothingCutOff, goBack, openApp, refuse } from "./app";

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

/** What is in every 100th paragraph of `LONG`, so each match is far from the one before. */
const FAR_APART = "00.";

/** Marks a test that runs in WebKit too (`playwright.config.ts`). */
const IN_WEBKIT = { tag: "@webkit" };

/** Goes on to the next control. WebKit leaves the buttons out without Alt, as Safari does. */
const NEXT_CONTROL = "Alt+Tab";

/** How far down the page is scrolled, in pixels, two frames from now: WebKit scrolls to a field
 *  a moment after a key is pressed in it. */
const scrolled = (page: Page) =>
  page.locator(".app").evaluate(async (app) => {
    for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
    return app.scrollTop;
  });

/** Scrolls the page `by` pixels further down. */
const scrollDown = (page: Page, by: number) => page.locator(".app").evaluate((app, down) => void (app.scrollTop += down), by);

/** Where the header ends, in pixels from the window's top. */
const headerEnd = async (page: Page) => (await page.getByRole("banner").boundingBox())!.height;

/** The search's button, then its field. */
async function openSearch(page: Page) {
  await page.getByRole("button", { name: "Search", exact: true }).click();
  return page.getByLabel("Search this transcript");
}

/** Opens the newest transcript from the home page. */
async function openTranscript(page: Page, answers: Record<string, unknown> = {}) {
  await openApp(page, { export_transcript: "~/Downloads/a.srt", show_transcript: null, ...answers });
  await page.getByRole("button", { name: "Macroeconomics II, Lecture 7", exact: true }).click();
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

for (const [how, close] of [
  ["Escape", (page: Page) => page.keyboard.press("Escape")],
  ["the cross", (page: Page) => page.getByRole("button", { name: "Close search" }).click()],
] as const) {
  test(`closing the search with ${how} leaves the text where it is`, IN_WEBKIT, async ({ page }) => {
    await openTranscript(page, { open_history: LONG });
    await (await openSearch(page)).fill(FAR_APART);
    await expect.poll(() => scrolled(page)).toBeGreaterThan(0);
    const before = await scrolled(page);
    await close(page);
    await expect(page.getByRole("button", { name: "Search", exact: true })).toBeFocused();
    expect(await scrolled(page)).toBe(before);
  });
}

test("the keyboard goes through the header without moving the text", IN_WEBKIT, async ({ page }) => {
  await openTranscript(page, { open_history: LONG });
  await scrollDown(page, 5000);
  await page.getByRole("button", { name: "Lectures" }).focus();
  for (const name of ["Search", "Copy all", "Save a copy"]) {
    await page.keyboard.press(NEXT_CONTROL);
    await expect(page.getByRole("button", { name, exact: true })).toBeFocused();
    expect(await scrolled(page), name).toBe(5000);
  }
});

test("typing what the text does not have leaves it where it is", IN_WEBKIT, async ({ page }) => {
  await openTranscript(page, { open_history: LONG });
  await openSearch(page);
  await scrollDown(page, 5000);
  await page.keyboard.type("Keynes");
  await expect(page.getByText("No match")).toBeVisible();
  expect(await scrolled(page)).toBe(5000);
});

test("Enter pressed quickly ends with the match in view, under the header", IN_WEBKIT, async ({ page }) => {
  await openTranscript(page, { open_history: LONG });
  await (await openSearch(page)).fill(FAR_APART);
  const match = page.locator("mark.cur");
  // Several times: what else scrolls the page at each key only sometimes comes last.
  for (const place of [4, 7, 3, 6, 2]) {
    await Promise.all([1, 2, 3].map(() => page.keyboard.press("Enter")));
    await expect(page.getByText(`${place} of 7`)).toBeVisible();
    await scrolled(page);
    await expect(match).toBeInViewport({ ratio: 1 });
    expect((await match.boundingBox())!.y).toBeGreaterThan(await headerEnd(page));
  }
});

test("a button in the text comes out from under the header with the focus", IN_WEBKIT, async ({ page }) => {
  await openTranscript(page, { open_history: LONG });
  const show = page.getByRole("button", { name: "Show in Finder" });
  await scrollDown(page, (await show.boundingBox())!.y);
  await page.getByRole("button", { name: "Save a copy" }).focus();
  await page.keyboard.press(NEXT_CONTROL);
  await expect(show).toBeFocused();
  expect((await show.boundingBox())!.y).toBeGreaterThanOrEqual(await headerEnd(page));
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

test("copies the whole transcript as the .txt has it, and says when it cannot", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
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
