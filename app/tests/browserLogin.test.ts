import { expect, it, vi } from "vitest";

import { browserLogin, useBrowserLogin, type BrowserLogin } from "../src/api/tauri";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", () => import("./fakeTauri").then(({ invoke, FakeChannel }) => ({ invoke, Channel: FakeChannel })));

/** The setting as Rust sends it to someone who comes from an earlier version. */
const UPDATED: BrowserLogin = { on: false, choice: null, noticeDue: true };

it("the setting that reads a browser's login is loaded from Rust and saved there", async () => {
  fake.handlers.set("browser_login", () => UPDATED);
  fake.handlers.set("use_browser_login", ({ on }) => ({ ...UPDATED, on, noticeDue: false }));
  expect(await browserLogin()).toEqual(UPDATED);
  expect(await useBrowserLogin(true)).toEqual({ on: true, choice: null, noticeDue: false });
  expect(invoke).toHaveBeenLastCalledWith("use_browser_login", { on: true });
});
