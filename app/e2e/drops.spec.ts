/** A cookies.txt dropped on the window, as Rust reports it: the overlay, the file in use,
 *  the question whether to delete it after use, Change, and refused drops. */

import { expect, test, type Page } from "@playwright/test";

import { DROPPED, GENERAL, LINK } from "../tests/answers";
import { CHANNEL, expectCall, expectNothingCutOff, openApp, sendDrop } from "./app";

/** Opens the main screen with the link pasted and Rust's general settings as `general`. */
async function withLink(page: Page, general = GENERAL, dropped = DROPPED) {
  await openApp(page, { general_settings: general, dropped_cookies: dropped, forget_dropped: null, choose_delete_dropped: general });
  await page.getByLabel("Lecture link").fill(LINK);
  await expect(page.getByText("The link looks fine.")).toBeVisible();
}

test("shows where to drop while a file is dragged over the window", async ({ page }) => {
  await withLink(page);
  await sendDrop(page, { kind: "hover" });
  await expect(page.getByText("Drop your cookies.txt to log in with it")).toBeVisible();
  await expectCall(page, "watch_drops", { onDrop: CHANNEL });
  await expectNothingCutOff(page);
  await sendDrop(page, { kind: "leave" });
  await expect(page.getByText("Drop your cookies.txt to log in with it")).toHaveCount(0);
});

test("uses the file Rust took, and asks once whether to delete it after use", async ({ page }) => {
  await withLink(page);
  await sendDrop(page, { kind: "taken", fileName: "cookies.txt" });
  await expect(page.getByText("Using cookies.txt for mediaserver.unige.ch")).toBeVisible();
  await expectCall(page, "dropped_cookies", { link: LINK });
  const dialog = page.getByRole("alertdialog", { name: "Delete the cookies.txt after use?" });
  await expect(dialog).toContainText("permanently");
  await expectNothingCutOff(page);
  await page.getByRole("button", { name: "Delete after use" }).click();
  await expectCall(page, "choose_delete_dropped", { delete: true });
  await expect(dialog).toHaveCount(0);
});

test("keeps the file when asked to", async ({ page }) => {
  await withLink(page);
  await sendDrop(page, { kind: "taken", fileName: "cookies.txt" });
  await page.getByRole("button", { name: "Keep the file" }).click();
  await expectCall(page, "choose_delete_dropped", { delete: false });
});

test("asks nothing once the user has answered", async ({ page }) => {
  await withLink(page, { ...GENERAL, deleteDropped: true });
  await sendDrop(page, { kind: "taken", fileName: "cookies.txt" });
  await expect(page.getByText("Using cookies.txt for mediaserver.unige.ch")).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
});

test("says when the file has no login for the site, and Change forgets it", async ({ page }) => {
  await withLink(page, { ...GENERAL, deleteDropped: false }, { fileName: "export.txt", host: "mediaserver.unige.ch", count: 0 });
  await sendDrop(page, { kind: "taken", fileName: "export.txt" });
  await expect(page.getByText("export.txt has no login for mediaserver.unige.ch")).toBeVisible();
  await page.getByRole("button", { name: "Change" }).click();
  await expectCall(page, "forget_dropped");
  await expect(page.getByText("Using your Dia login")).toBeVisible();
  await expect(page.getByRole("region", { name: "Log in with a cookies.txt" })).toBeVisible();
});

test("stops using the file when the cookies.txt switch is turned off", async ({ page }) => {
  await withLink(page, { ...GENERAL, deleteDropped: false });
  await sendDrop(page, { kind: "taken", fileName: "cookies.txt" });
  const toggle = page.getByRole("switch", { name: /cookies\.txt instead/ });
  await expect(toggle).toBeChecked();
  await page.getByText("Log in with a cookies.txt instead").click();
  await expectCall(page, "forget_dropped");
  await expect(page.getByText("Using your Dia login")).toBeVisible();
  await expect(toggle).not.toBeChecked();
});

test("says why Rust refused a drop, and keeps the file it kept", async ({ page }) => {
  await withLink(page, { ...GENERAL, deleteDropped: false });
  await sendDrop(page, { kind: "refused", reason: "Drop one file at a time. 3 files were dropped.", kept: null });
  await expect(page.getByRole("alert")).toHaveText("Drop one file at a time. 3 files were dropped.");
  await sendDrop(page, { kind: "taken", fileName: "cookies.txt" });
  await sendDrop(page, { kind: "refused", reason: "notes.pdf is not a cookies.txt. Drop a cookies.txt file.", kept: "cookies.txt" });
  await expect(page.getByText("Using cookies.txt for mediaserver.unige.ch")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveText("notes.pdf is not a cookies.txt. Drop a cookies.txt file.");
});

test("explains how to export a cookies.txt", async ({ page }) => {
  await withLink(page);
  await page.getByText("Log in with a cookies.txt instead").click();
  const guide = page.getByRole("region", { name: "Log in with a cookies.txt" });
  await expect(guide.getByRole("listitem").last()).toContainText("You can also drop a cookies.txt anywhere in this window.");
  await expect(page.getByRole("img", { name: "Drop zone for a cookies.txt file" })).toHaveText("Drop your cookies.txt here");
  await expectNothingCutOff(page);
});
