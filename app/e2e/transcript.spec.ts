/** The transcript screen: the text with its times and the break, search, Copy all,
 *  Export through Rust and Show in Finder. */

import { expect, test, type Page } from "@playwright/test";

import { TRANSCRIPT } from "../tests/answers";
import { answer, expectCall, expectNothingCutOff, openApp, refuse } from "./app";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

/** Opens the newest transcript from Recent on the main screen. */
async function openTranscript(page: Page) {
  await openApp(page, { export_transcript: "~/Downloads/a.srt", show_transcript: null });
  await page.getByRole("region", { name: "Recent" }).getByRole("button", { name: /Macroeconomics II/ }).click();
  await expect(page.getByRole("heading", { name: "Macroeconomics II, Lecture 7" })).toBeVisible();
}

test("shows the title, the day, the language, the length and the text with its times", async ({ page }) => {
  await openTranscript(page);
  await expect(page.getByText("13 Oct 2026")).toBeVisible();
  await expect(page.getByText("1h 45min")).toBeVisible();
  await expect(page.getByText("0:38:41")).toBeVisible();
  await expect(page.getByRole("separator")).toHaveText("Break skipped, 17 min");
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByLabel("Lecture link")).toBeVisible();
});

test("finds a phrase in any case and steps through the matches both ways", async ({ page }) => {
  await openTranscript(page);
  const search = page.getByLabel("Search in transcript");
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
});

test("copies the whole transcript as the .txt has it, and says when it cannot", async ({ page }) => {
  await openTranscript(page);
  await page.getByRole("button", { name: "Copy all" }).click();
  await expect(page.getByRole("status")).toHaveText("Copied the whole transcript.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(TRANSCRIPT.text);
  await page.evaluate(() => (navigator.clipboard.writeText = () => Promise.reject(new Error("denied"))));
  await page.getByRole("button", { name: "Copy all" }).click();
  await expect(page.getByRole("status")).toHaveText("The transcript could not be copied.");
});

test("exports through Rust in the format picked, and says why it could not", async ({ page }) => {
  await openTranscript(page);
  await page.getByRole("button", { name: "Export" }).click();
  const menu = page.getByRole("menu", { name: "Export as" });
  await expect(menu.getByRole("menuitem")).toHaveText(["Plain text.txt", "Subtitles.srt", "Web subtitles.vtt"]);
  await expectNothingCutOff(page);
  await menu.getByRole("menuitem", { name: /\.srt/ }).click();
  await expectCall(page, "export_transcript", { format: "srt", id: 7 });
  await expect(page.getByRole("status")).toHaveText("Exported to ~/Downloads/a.srt.");
  await refuse(page, "export_transcript", "the file could not be saved: disk full");
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("menuitem", { name: /\.vtt/ }).click();
  await expect(page.getByRole("status")).toHaveText("The file could not be saved: disk full.");
});

test("says nothing when the save dialog is closed", async ({ page }) => {
  await openTranscript(page);
  await answer(page, "export_transcript", null);
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("menuitem", { name: /\.txt/ }).click();
  await expectCall(page, "export_transcript", { format: "txt", id: 7 });
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("asks Rust to show the transcript in the Finder, and says why if it cannot", async ({ page }) => {
  await openTranscript(page);
  await page.getByRole("button", { name: "Show in Finder" }).click();
  await expectCall(page, "show_transcript", { id: 7 });
  await expect(page.getByRole("status")).toHaveCount(0);
  await refuse(page, "show_transcript", "no transcript has been made yet");
  await page.getByRole("button", { name: "Show in Finder" }).click();
  await expect(page.getByRole("status")).toHaveText("No transcript has been made yet.");
});
