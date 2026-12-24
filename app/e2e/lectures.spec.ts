/** The lectures on the home page: the list from Rust, its search, each line's menu, deleting,
 *  and the empty, loading and failed states. */

import { expect, test, type Page } from "@playwright/test";

import { GONE_FOLDER, HISTORY_ROWS, manyLectures, REFUSED_FOLDER, transcriptOf } from "../tests/answers";
import { answer, calls, expectCall, expectNothingCutOff, finish, goBack, hold, openApp } from "./app";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

const MACRO = "Macroeconomics II, Lecture 7";
const DROIT = "Droit des obligations, cours 5";

/** The button with the title of a lecture, which opens it. */
const lecture = (page: Page, title: string) => page.getByRole("button", { name: title, exact: true });

/** Picks `item` in the menu of the lecture titled `title`. */
async function pick(page: Page, title: string, item: string) {
  await page.getByRole("button", { name: `More for ${title}` }).click();
  await page.getByRole("menu", { name: title }).getByRole("menuitem", { name: item }).click();
}

test("lists the lectures with their length and day, opens one through Rust and goes back", async ({ page }) => {
  await openApp(page, { open_history: transcriptOf(HISTORY_ROWS[1]) });
  const first = page.getByRole("listitem").filter({ has: lecture(page, MACRO) });
  await expect(first).toContainText("1h 45min");
  await expect(first).toContainText("13 Oct");
  await expectNothingCutOff(page);
  await lecture(page, DROIT).click();
  await expectCall(page, "open_history", { id: 1 });
  await expect(page.getByRole("heading", { name: DROIT })).toBeVisible();
  await goBack(page);
  await expect(page.getByLabel("Lecture link")).toBeVisible();
});

test("copies and saves a lecture from its menu, by its id", async ({ page }) => {
  await openApp(page, { open_history: transcriptOf(HISTORY_ROWS[0]), export_transcript: "~/Downloads/a.srt" });
  await page.getByRole("button", { name: `More for ${MACRO}` }).click();
  await expectNothingCutOff(page);
  await page.getByRole("menuitem", { name: "Copy text" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`[0:00:00] ${MACRO}\n`);
  await pick(page, MACRO, "Save a copy as subtitles");
  await expectCall(page, "export_transcript", { format: "srt", id: 2 });
  await expect(page.getByText("Copy saved to Downloads/a.srt")).toBeVisible();
});

test("deletes only after asking, and shows the lectures Rust says are left", async ({ page }) => {
  await openApp(page, { delete_history: [HISTORY_ROWS[1]] });
  await pick(page, MACRO, "Delete");
  const dialog = page.getByRole("alertdialog", { name: "Delete this transcript?" });
  await expect(dialog).toContainText(MACRO);
  await expect(dialog.getByRole("heading")).toHaveCSS("font-size", "19px");
  await expectNothingCutOff(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await calls(page, "delete_history")).toEqual([]);
  await expect(page.getByRole("button", { name: `More for ${MACRO}` })).toBeFocused();
  await pick(page, MACRO, "Delete");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expectCall(page, "delete_history", { id: 2 });
  await expect(lecture(page, MACRO)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Your lectures" })).toBeFocused();
});

test("says why Rust could not open a transcript", async ({ page }) => {
  await openApp(page, {}, { open_history: "this transcript's files could not be read: gone" });
  await lecture(page, MACRO).click();
  await expect(page.getByRole("alert")).toHaveText("This transcript's files could not be read: gone.");
});

test("searches titles with the keyboard, and Escape closes the search", async ({ page }) => {
  await openApp(page);
  const magnifier = page.getByRole("button", { name: "Search your lectures" });
  await magnifier.press("Enter");
  const field = page.getByRole("searchbox", { name: "Search your lectures" });
  await expect(field).toBeFocused();
  await page.keyboard.type("droit");
  await expect(lecture(page, MACRO)).toHaveCount(0);
  await expect(lecture(page, DROIT)).toBeVisible();
  await field.fill("biology");
  await expect(page.getByText("No lecture is called “biology”. This searches titles, not the text inside.")).toBeVisible();
  await field.press("Enter");
  expect(await calls(page, "add_to_queue")).toEqual([]);
  await expectNothingCutOff(page);
  await page.keyboard.press("Escape");
  await expect(magnifier).toBeFocused();
  await expect(lecture(page, MACRO)).toBeVisible();
});

/** How thick the focus ring is, drawn along the inside of the line's edge. */
const RING = 2;

/** How far from the line's ends the ring is straight. */
const CORNER = 16;

test("draws the focus ring round the whole line, uncovered by the line under it, and one at a time", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openApp(page);
  const title = lecture(page, MACRO);
  const line = page.getByRole("listitem").filter({ has: title });
  const more = page.getByRole("button", { name: `More for ${MACRO}` });
  const { x, y, width, height } = (await line.boundingBox())!;
  const clip = { x: x + CORNER, y: Math.round(y + height) - RING, width: width - 2 * CORNER, height: RING };
  const without = await page.screenshot({ clip });

  await page.getByRole("button", { name: "Search your lectures" }).focus();
  await page.keyboard.press("Tab");
  await expect(title).toBeFocused();
  await expect(line).toHaveCSS("outline-style", "solid");
  await expect(title).toHaveCSS("outline-style", "none");
  const ring = await page.screenshot({ clip });
  expect(ring.equals(without)).toBe(false);
  await lecture(page, DROIT).hover();
  expect((await page.screenshot({ clip })).equals(ring)).toBe(true);

  await page.keyboard.press("Tab");
  await expect(more).toBeFocused();
  await expect(more).toHaveCSS("outline-style", "solid");
  await expect(line).toHaveCSS("outline-style", "none");
});

test("cuts a long list into months, with the search in reach while it scrolls", async ({ page }) => {
  await openApp(page, { history_rows: manyLectures(52) });
  await expect(page.getByRole("heading", { level: 2 })).toHaveText("Your lectures 52");
  await expect(page.getByRole("heading", { level: 3 }).first()).toHaveText("December 2026");
  await lecture(page, "Macroeconomics II, lecture 1").scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "Search your lectures" })).toBeInViewport({ ratio: 1 });
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "More for Macroeconomics II, lecture 1", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Delete" })).toBeInViewport({ ratio: 1 });
});

test("goes back from a transcript to the same place in the list, with the focus on its lecture", async ({ page }) => {
  const rows = manyLectures(52);
  await openApp(page, { history_rows: rows, open_history: transcriptOf(rows[30]) });
  const opened = lecture(page, rows[30].title);
  const top = () => opened.evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await opened.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const before = await top();
  await opened.click();
  await expect(page.getByRole("heading", { name: rows[30].title })).toBeVisible();
  await goBack(page);
  await expect(opened).toBeFocused();
  expect(await top()).toBe(before);

  await page.getByRole("button", { name: "Search your lectures" }).click();
  await page.keyboard.type("lecture 2");
  await opened.click();
  await expect(page.getByRole("heading", { name: rows[30].title })).toBeVisible();
  await goBack(page);
  await expect(opened).toBeFocused();
  await expect(page.getByRole("searchbox")).toHaveValue("lecture 2");
});

test("cuts a very long title at one line, with the whole of it on hover", async ({ page }) => {
  const title = "A lecture with a title much longer than the window is wide, ".repeat(4).trim();
  await openApp(page, { history_rows: [{ ...HISTORY_ROWS[0], title }] });
  const button = lecture(page, title);
  await expect(button).toHaveAttribute("title", title);
  const line = await button.evaluate((el) => ({ lines: el.getClientRects().length, height: el.clientHeight, right: el.getBoundingClientRect().right }));
  expect(line.lines).toBe(1);
  expect(line.height).toBeLessThan(60);
  await expect(page.getByRole("button", { name: `More for ${title}` })).toBeInViewport({ ratio: 1 });
});

test("shows the first steps before the first lecture", async ({ page }) => {
  await openApp(page, { history_rows: [] });
  await expect(page.getByRole("listitem")).toHaveText([
    "Open the lecture in your browser.",
    "Copy its address from the bar at the top.",
    "Paste it above and press Transcribe.",
  ]);
  await expect(page.getByRole("heading", { name: "Your lectures" })).toHaveCount(0);
  await expectNothingCutOff(page);
});

test("says while the lectures load, and when Rust could not read them, with Try again", async ({ page }) => {
  await openApp(page, {}, { history_rows: "bad" });
  await expect(page.getByRole("alert")).toHaveText(
    "Lectern could not read your list of transcripts. Check that the folder Documents/Lectern Transcripts still exists, then try again.",
  );
  await expectNothingCutOff(page);
  await hold(page, "history_rows");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Loading your lectures…")).toBeVisible();
  await expectNothingCutOff(page);
  await answer(page, "history_rows", HISTORY_ROWS);
  await finish(page, "history_rows", HISTORY_ROWS);
  await expect(lecture(page, MACRO)).toBeVisible();
});

test("names a folder that is gone instead of the first steps, and lists its lectures once it is back", async ({ page }) => {
  await openApp(page, { history_rows: [], unread_folders: [GONE_FOLDER] });
  await expect(page.getByRole("alert")).toContainText("Lectern cannot find the folder Documents/Lectern Transcripts");
  await expect(page.getByText("Open the lecture in your browser.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try again" })).toBeInViewport({ ratio: 1 });
  await expectNothingCutOff(page);
  await answer(page, "history_rows", HISTORY_ROWS);
  await answer(page, "unread_folders", []);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(lecture(page, MACRO)).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("names a folder the Mac refuses above the lectures of the others", async ({ page }) => {
  await openApp(page, { unread_folders: [REFUSED_FOLDER] });
  await expect(page.getByRole("alert")).toContainText("Your Mac does not let Lectern read the folder Documents/Lectern Transcripts");
  await expect(lecture(page, MACRO)).toBeVisible();
  await expectNothingCutOff(page);
});
