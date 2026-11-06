/** What the window asks Rust when it opens, before the user does anything. */

import { test } from "@playwright/test";

import { CHANNEL, expectCall, openApp } from "./app";

test("loads the browsers, the settings, the model, the licence and History, and listens", async ({ page }) => {
  await openApp(page);
  for (const command of ["browsers", "general_settings", "model_status", "licence_status", "history_rows", "check_update"]) {
    await expectCall(page, command);
  }
  await expectCall(page, "renew_licence", { onAsking: CHANNEL });
  await expectCall(page, "watch_drops", { onDrop: CHANNEL });
  await expectCall(page, "watch_quit", { onRequest: CHANNEL });
});
