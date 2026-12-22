/** The Privacy page: what Lectern reads, keeps and sends. */

import { expect, test } from "@playwright/test";

import { expectNothingCutOff, goBack } from "./app";
import { openPrivacy } from "./settings";

test("says what is read, kept and sent, naming the chosen browser", async ({ page }) => {
  const panel = await openPrivacy(page);
  await expect(panel.getByText(/the login for that site only, from Dia/)).toBeVisible();
  await expect(panel.getByText("Never the recording, the audio or the transcript.")).toBeVisible();
  await expect(panel.getByText("Your licence key, which holds your email, saved on this computer.")).toBeVisible();
  await expect(panel.getByText(/^The speech model is downloaded once from huggingface\.co\./)).toBeVisible();
  await expect(panel.getByText(/^The licence service keeps the licence id, the random ids and the dates/)).toBeVisible();
  await expectNothingCutOff(page);
  await goBack(page, "Settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});
