/** History: the past transcripts from Rust, search, open, copy, export and delete, and the
 *  loading, empty and failed states. */

import { expect, test, type Page } from "@playwright/test";

import { HISTORY_ROWS, transcriptOf } from "../tests/answers";
import { answer, expectCall, expectNothingCutOff, finish, hold, openApp, refuse, sidebar } from "./app";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

/** Opens History from the sidebar, with Rust's other answers as given. */
async function openHistory(page: Page, answers: Record<string, unknown> = {}) {
  await openApp(page, { open_history: transcriptOf(HISTORY_ROWS[1]), export_transcript: "~/Downloads/a.srt", ...answers });
  await sidebar(page, "History").click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
}

/** The row of the transcript titled `title`. */
const row = (page: Page, title: string) => page.getByRole("listitem").filter({ has: page.getByRole("button", { name: title, exact: true }) });

test("lists past transcripts with their date and length, and each icon's tooltip", async ({ page }) => {
  await openHistory(page);
  const first = row(page, "Macroeconomics II, Lecture 7");
  await expect(first.getByText("13 Oct 2026")).toBeVisible();
  await expect(first.getByText("1h 45min")).toBeVisible();
  const titles = await first.locator("button[title]").evaluateAll((icons) => icons.map((icon) => icon.getAttribute("title")));
  expect(titles).toEqual(["Open", "Copy", "Download", "Delete"]);
  await expect(sidebar(page, "History")).toHaveAttribute("aria-current", "page");
  await expectNothingCutOff(page);
});

test("finds a transcript by its title and says when none matches", async ({ page }) => {
  await openHistory(page);
  const search = page.getByLabel("Search transcripts");
  await search.fill("droit");
  await expect(page.getByRole("button", { name: "Macroeconomics II, Lecture 7", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Droit des obligations, cours 5", exact: true })).toBeVisible();
  await search.fill("physics");
  await expect(page.getByText("No transcript matches.")).toBeVisible();
  await expectNothingCutOff(page);
});

test("opens a transcript through Rust and goes back to the list", async ({ page }) => {
  await openHistory(page);
  await page.getByRole("button", { name: "Open Droit des obligations, cours 5" }).click();
  await expectCall(page, "open_history", { id: 1 });
  await expect(page.getByRole("heading", { name: "Droit des obligations, cours 5" })).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Back to History" }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
});

test("copies a row's text, and exports that row's own file by its id", async ({ page }) => {
  await openHistory(page, { open_history: transcriptOf(HISTORY_ROWS[0]) });
  await page.getByRole("button", { name: "Copy Macroeconomics II, Lecture 7" }).click();
  await expect(page.getByText("Copied the whole transcript.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("[0:00:00] Macroeconomics II, Lecture 7\n");
  await page.getByRole("button", { name: "Export Macroeconomics II, Lecture 7" }).click();
  await page.getByRole("menuitem", { name: /\.srt/ }).click();
  await expectCall(page, "export_transcript", { format: "srt", id: 2 });
  await expect(page.getByText("Exported to ~/Downloads/a.srt.")).toBeVisible();
});

test("deletes only after asking, and shows the rows Rust says are left", async ({ page }) => {
  await openHistory(page, { delete_history: [HISTORY_ROWS[1]] });
  await page.getByRole("button", { name: "Delete Macroeconomics II, Lecture 7" }).click();
  await expect(page.getByRole("alertdialog", { name: "Delete this transcript?" })).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Delete Macroeconomics II, Lecture 7" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expectCall(page, "delete_history", { id: 2 });
  await expect(page.getByRole("button", { name: "Macroeconomics II, Lecture 7", exact: true })).toHaveCount(0);
});

test("says why Rust could not open or delete a transcript", async ({ page }) => {
  await openHistory(page);
  await refuse(page, "open_history", "this transcript's files could not be read: gone");
  await refuse(page, "delete_history", "the transcript's files could not be deleted: busy");
  await page.getByRole("button", { name: "Macroeconomics II, Lecture 7", exact: true }).click();
  await expect(page.getByText("This transcript's files could not be read: gone.")).toBeVisible();
  await page.getByRole("button", { name: "Delete Macroeconomics II, Lecture 7" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("The transcript's files could not be deleted: busy.")).toBeVisible();
});

test("shows the empty state", async ({ page }) => {
  await openHistory(page, { history_rows: [] });
  await expect(page.getByText("No transcripts yet")).toBeVisible();
  await expect(page.getByText("Your finished transcripts will appear here.")).toBeVisible();
  await expect(page.getByLabel("Search transcripts")).toHaveCount(0);
  await expectNothingCutOff(page);
});

test("says while it loads, and when Rust could not read History, with Retry", async ({ page }) => {
  await openApp(page);
  await hold(page, "history_rows");
  await sidebar(page, "History").click();
  await expect(page.getByText("Loading your transcripts…")).toBeVisible();
  await finish(page, "history_rows", HISTORY_ROWS);
  await expect(page.getByRole("button", { name: "Macroeconomics II, Lecture 7", exact: true })).toBeVisible();
  await refuse(page, "history_rows", "History could not be read: bad");
  await sidebar(page, "Transcribe").click();
  await sidebar(page, "History").click();
  await expect(page.getByText("History could not be read")).toBeVisible();
  await expectNothingCutOff(page);
  await answer(page, "history_rows", HISTORY_ROWS);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("button", { name: "Macroeconomics II, Lecture 7", exact: true })).toBeVisible();
});
