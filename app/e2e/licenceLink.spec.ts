/** A licence key opened from a `lectern://` link: asked about first, cancelled or activated,
 *  then "Licence activated" on the main screen. */

import { expect, test } from "@playwright/test";

import { NO_PLAN, plan, TOO_MANY_MACS } from "../tests/answers";
import { answer, calls, CHANNEL, expectCall, expectNothingCutOff, openApp, refuse, sendLink, sidebar } from "./app";

/** The key a link opened, as Rust sends it. */
const LINK_KEY = { id: 1, plan: "yearly", email: "sam@example.com", replaces: false } as const;

test("asks before activating a key from a link, drops it on Cancel and activates it on Activate", async ({ page }) => {
  await openApp(page);
  await expectCall(page, "watch_licence_links", { onLink: CHANNEL });
  await sidebar(page, "History").click();
  await sendLink(page, LINK_KEY);
  const dialog = page.getByRole("alertdialog", { name: "Activate this licence?" });
  await expect(dialog).toContainText("with a Yearly licence for sam@example.com.");
  await expect(dialog.getByRole("button", { name: "Activate" })).toBeFocused();
  await expectNothingCutOff(page);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expectCall(page, "cancel_link", { id: 1 });
  await expect(dialog).toHaveCount(0);
  expect(await calls(page, "activate_link")).toEqual([]);

  const active = { ...NO_PLAN, plan: plan() };
  for (const command of ["activate_link", "licence_status", "renew_licence"]) await answer(page, command, active);
  await sendLink(page, { ...LINK_KEY, id: 2, replaces: true });
  await expect(dialog).toContainText("It replaces the key saved on this computer.");
  await dialog.getByRole("button", { name: "Activate" }).click();
  await expectCall(page, "activate_link", { id: 2 });
  const banner = page.getByRole("status").filter({ hasText: "Licence activated" });
  await expect(banner).toContainText("Your Yearly plan for sam@example.com is active on this computer.");
  await expect(page.getByLabel("Lecture link")).toBeVisible();
  await expectNothingCutOff(page);
  await banner.getByRole("button", { name: "Dismiss" }).click();
  await expect(banner).toHaveCount(0);
});

test("says why Rust did not activate a key from a link, in the words a pasted key gets", async ({ page }) => {
  await openApp(page);
  await refuse(page, "activate_link", TOO_MANY_MACS);
  await expectCall(page, "watch_licence_links", { onLink: CHANNEL });
  await sendLink(page, LINK_KEY);
  await page.getByRole("alertdialog").getByRole("button", { name: "Activate" }).click();
  await expect(page.getByRole("alert")).toContainText("The licence was not activated");
  await expect(page.getByRole("alert")).toContainText(`${TOO_MANY_MACS} Paid and still stuck?`);
});
