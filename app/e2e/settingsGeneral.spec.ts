/** Settings, General: the default language, the output folder, keeping the recording and
 *  deleting a dropped cookies.txt, each saved through Rust. */

import { expect, test } from "@playwright/test";

import { GENERAL } from "../tests/answers";
import { answer, expectCall, expectNothingCutOff, openApp, refuse, sidebar } from "./app";
import { openSettings } from "./settings";

test("saves the default language, which the Transcribe screen then starts with", async ({ page }) => {
  const panel = await openSettings(page, "General", { choose_language: { ...GENERAL, language: "fr" } });
  const picker = panel.getByLabel("Default transcript language");
  await expect(picker).toHaveValue("en");
  await expectNothingCutOff(page);
  await picker.selectOption("fr");
  await expectCall(page, "choose_language", { code: "fr" });
  await expect(picker).toHaveValue("fr");
  await sidebar(page, "Transcribe").click();
  await expect(page.getByLabel("Transcript language")).toHaveValue("fr");
});

test("starts the Transcribe screen with the language saved before", async ({ page }) => {
  await openApp(page, { general_settings: { ...GENERAL, language: "de" } });
  await expect(page.getByLabel("Transcript language")).toHaveValue("de");
});

test("changes the output folder through the dialog Rust opens, and says when it refused one", async ({ page }) => {
  const panel = await openSettings(page, "General", { choose_output_folder: { ...GENERAL, outputFolder: "/Volumes/USB/Lectures" } });
  await expect(panel.getByText("~/Documents/Lectern Transcripts")).toBeVisible();
  await expect(panel.getByText("Settings are saved on this computer only.")).toBeVisible();
  await panel.getByRole("button", { name: "Change" }).click();
  await expectCall(page, "choose_output_folder");
  await expect(panel.getByText("/Volumes/USB/Lectures")).toBeVisible();
  await refuse(page, "choose_output_folder", "cannot write in this folder: Permission denied");
  await panel.getByRole("button", { name: "Change" }).click();
  await expect(panel.getByRole("alert")).toHaveText("Lectern cannot use that folder. Choose a folder you can write to.");
  await expect(panel.getByText("/Volumes/USB/Lectures")).toBeVisible();
  await expectNothingCutOff(page);
});

test("keeps the downloaded recording only once the user turns it on", async ({ page }) => {
  const panel = await openSettings(page, "General", { choose_keep_media: { ...GENERAL, keepMedia: true } });
  const toggle = panel.getByRole("switch", { name: /Keep the downloaded media/ });
  await expect(toggle).not.toBeChecked();
  await expect(panel.getByText(/^Off\. Lectern deletes the video and audio/)).toBeVisible();
  await panel.getByText(/^Keep the downloaded media/).click();
  await expectCall(page, "choose_keep_media", { keep: true });
  await expect(toggle).toBeChecked();
  await expect(panel.getByText(/^On\. Lectern keeps the recording next to the transcript/)).toBeVisible();
});

test("asks before deleting a dropped cookies.txt until the user chooses", async ({ page }) => {
  const panel = await openSettings(page, "General", { choose_delete_dropped: { ...GENERAL, deleteDropped: true } });
  await expect(panel.getByText("Lectern asks the first time you drop one.")).toBeVisible();
  await panel.getByText(/^Delete a dropped cookies\.txt/).click();
  await expectCall(page, "choose_delete_dropped", { delete: true });
  await expect(panel.getByText(/^On\. Lectern deletes it permanently/)).toBeVisible();
  await answer(page, "choose_delete_dropped", { ...GENERAL, deleteDropped: false });
  await panel.getByText(/^Delete a dropped cookies\.txt/).click();
  await expectCall(page, "choose_delete_dropped", { delete: false });
  await expect(panel.getByText(/^Off\. Lectern leaves the file where it is\./)).toBeVisible();
});

test("has no output folder line when Rust could not give the settings", async ({ page }) => {
  const panel = await openSettings(page, "General", {}, { general_settings: "the settings could not be read" });
  await expect(panel.getByText("Output folder")).toHaveCount(0);
  await expect(panel.getByLabel("Default transcript language")).toHaveValue("en");
});
