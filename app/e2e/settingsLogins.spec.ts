/** Settings, Logins: nothing looks at a browser until the user has Lectern read one's login, then
 *  the browser chosen, saved through Rust, and what it needs. */

import { expect, test } from "@playwright/test";

import { BROWSER_LOGIN_OFF, BROWSER_LOGIN_ON, NO_BROWSERS } from "../tests/answers";
import { answer, calls, expectCall, expectNothingCutOff } from "./app";
import { openSettings } from "./settings";

/** `browser_login` with the browser `id` chosen. */
const chosen = (id: string) => ({ ...BROWSER_LOGIN_ON, choice: { ...BROWSER_LOGIN_ON.choice!, chosen: id } });

test("reads a browser's login only once turned on, then the browser picked", async ({ page }) => {
  const group = await openSettings(page, "Logins", { use_browser_login: BROWSER_LOGIN_ON, choose_browser: NO_BROWSERS });
  const toggle = group.getByRole("switch", { name: "Use a browser's login instead" });
  await expect(toggle).not.toBeChecked();
  await expect(group.getByRole("combobox")).toHaveCount(0);
  expect(await calls(page, "site_logins")).toEqual([]);
  await toggle.click();
  await expectCall(page, "use_browser_login", { on: true });
  const picker = group.getByRole("combobox", { name: "Browser" });
  await expect(picker).toHaveValue("arc");
  await expectNothingCutOff(page);
  await answer(page, "browser_login", chosen("safari"));
  await picker.selectOption("safari");
  await expectCall(page, "choose_browser", { id: "safari" });
  await expect(picker).toHaveValue("safari");
  await expect(group.getByText(/^Lectern can read Safari only with it\./)).toBeVisible();
  await expectNothingCutOff(page);
  await answer(page, "use_browser_login", BROWSER_LOGIN_OFF);
  await toggle.click();
  await expectCall(page, "use_browser_login", { on: false });
  await expect(picker).toHaveCount(0);
});

test("says what to do when System Settings does not open", async ({ page }) => {
  const group = await openSettings(page, "Logins", { browser_login: chosen("safari") }, { open_full_disk_access_settings: "no" });
  await group.getByRole("button", { name: "Open System Settings" }).click();
  await expect(group.getByText(/^System Settings did not open\./)).toBeVisible();
  await expectNothingCutOff(page);
});

test("signs out of the logins made inside Lectern", async ({ page }) => {
  const group = await openSettings(page, "Logins", { sign_out_inside: null });
  await group.getByRole("button", { name: "Sign out" }).click();
  await expectCall(page, "sign_out_inside");
  await expect(group.getByText("Signed out. The next lecture asks you to log in again.")).toBeVisible();
});
