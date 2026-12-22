/** What every page shares, with the keyboard alone: the header's way back, a dialog that keeps
 *  the focus, and a menu. */

import { expect, test } from "@playwright/test";

import { calls, openApp, sendQuitRequest, sendState, startTranscribing } from "./app";

test("goes from the header to a page and back the way it came", async ({ page }) => {
  await openApp(page);
  await page.getByRole("banner").getByRole("button", { name: "Settings" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByRole("main")).toBeFocused();
  await page.getByRole("button", { name: "Read" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("button")).toHaveText(["Settings"]);
  await page.getByRole("button", { name: "Settings" }).press("Enter");
  await expect(page.getByRole("banner").getByRole("button")).toHaveText(["Lectures"]);
  await page.getByRole("button", { name: "Lectures" }).press("Enter");
  await expect(page.getByLabel("Lecture link")).toBeFocused();
});

test("keeps Tab in a dialog, and Escape leaves it with nothing done", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  const stop = page.getByRole("button", { name: "Stop", exact: true });
  await stop.press("Enter");
  const dialog = page.getByRole("alertdialog", { name: "Stop this transcription?" });
  await expect(dialog.getByRole("button", { name: "Keep going" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Stop and discard" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Keep going" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(stop).toBeFocused();
  expect(await calls(page, "cancel_job")).toEqual([]);
});

test("opens a menu, moves in it and picks a line", async ({ page }) => {
  await openApp(page, { export_transcript: "~/Downloads/a.txt" });
  const button = page.getByRole("button", { name: "More for Droit des obligations, cours 5" });
  await button.press("Enter");
  const menu = page.getByRole("menu", { name: "Droit des obligations, cours 5" });
  // Not 1: scrolling to it can stop a part of a pixel short.
  await expect(menu).toBeInViewport({ ratio: 0.99 });
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
  await expect.poll(() => calls(page, "export_transcript")).toHaveLength(1);
});

test("closes only the question on top with Escape", async ({ page }) => {
  await openApp(page);
  await startTranscribing(page);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await sendQuitRequest(page);
  const quit = page.getByRole("alertdialog", { name: "Stop the transcription and quit?" });
  await expect(quit).toBeVisible();
  // Draws the question under it again, so its keys are listened for after the other's.
  await sendState(page, "transcribe", "running", { kind: "progress", done: 0.5, total: 1 });
  await page.keyboard.press("Escape");
  await expect(quit).toHaveCount(0);
  await expect(page.getByRole("alertdialog", { name: "Stop this transcription?" })).toBeVisible();
});
