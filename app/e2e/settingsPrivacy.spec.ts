/** Settings, Privacy: what Lectern reads and never sends. */

import { expect, test } from "@playwright/test";

import { expectNothingCutOff } from "./app";
import { openSettings } from "./settings";

test("explains what is read and never sent, naming the chosen browser", async ({ page }) => {
  const panel = await openSettings(page, "Privacy");
  await expect(panel.getByText(/the login for that site only, from Dia/)).toBeVisible();
  await expect(panel.getByText("The recording, the audio or the transcript.")).toBeVisible();
  await expect(panel.getByText("Your licence key, checked on this computer.")).toBeVisible();
  await expect(panel.getByText(/apart from your key's licence id: sent with this computer's random id once/)).toBeVisible();
  await expectNothingCutOff(page);
  await page.getByRole("tab", { name: "General" }).click();
  await expect(page.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true");
});
