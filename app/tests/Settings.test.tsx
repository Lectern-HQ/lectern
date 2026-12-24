import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { BrowserLogin, GeneralSettings } from "../src/api/tauri";
import { setPlatform } from "../src/job/platform";
import { APP_VERSION } from "../src/job/messages";
import { SUPPORT_EMAIL } from "../src/job/plans";
import { BROWSER_LOGIN_OFF, BROWSER_LOGIN_ON, GENERAL, MODELS_INSTALLED, NO_BROWSERS, USABLE_LINK } from "./answers";
import { calls, fake, invoke } from "./fakeTauri";
import * as navigate from "./navigate";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** What the fake Rust side holds; each test starts from these. */
let login: BrowserLogin;
let general: GeneralSettings;

beforeEach(() => {
  login = BROWSER_LOGIN_OFF;
  general = GENERAL;
  fake.handlers.clear();
  fake.handlers.set("model_status", () => MODELS_INSTALLED);
  fake.handlers.set("watch_quit", () => undefined);
  fake.handlers.set("check_link", () => USABLE_LINK);
  fake.handlers.set("browser_login", () => login);
  fake.handlers.set("use_browser_login", (args) => (login = args.on ? BROWSER_LOGIN_ON : BROWSER_LOGIN_OFF));
  fake.handlers.set(
    "choose_browser",
    (args) => (login = { ...login, choice: { ...login.choice!, chosen: args.id as string } }),
  );
  fake.handlers.set("site_logins", () => ({ site: "mediaserver.unige.ch", loggedIn: ["arc"] }));
  fake.handlers.set("general_settings", () => general);
  fake.handlers.set("choose_language", (args) => (general = { ...general, language: args.code as string }));
  fake.handlers.set("choose_keep_media", (args) => (general = { ...general, keepMedia: args.keep as boolean }));
});

afterEach(() => {
  cleanup();
  setPlatform("macos");
  invoke.mockClear();
});

/** Opens the app on Settings; returns its group `title`. */
function openSettings(title?: Parameters<typeof navigate.openSettings>[0]) {
  render(<App />);
  return navigate.openSettings(title);
}

/** The switch that has Lectern read a browser's login. */
const browserSwitch = () => screen.findByRole("switch", { name: "Use a browser's login instead" });

/** The browser picked in Settings, once it shows. */
const browserPicker = () => screen.findByRole<HTMLSelectElement>("combobox", { name: "Browser" });

describe("Settings, Logins", () => {
  it("looks at no browser while a browser's login is off, as it is by default", async () => {
    render(<App />);
    await screen.findByRole("button", { name: "Settings" });
    invoke.mockClear();
    await navigate.openSettings();
    expect((await browserSwitch()).getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByRole("combobox", { name: "Browser" })).toBeNull();
    expect(calls("site_logins")).toEqual([]);
  });

  it("turns a browser's login on, with the browsers Rust can read, and off again", async () => {
    await openSettings();
    fireEvent.click(await browserSwitch());
    const picker = await browserPicker();
    expect(calls("use_browser_login")).toEqual([{ on: true }]);
    expect(picker.value).toBe("arc");
    expect([...picker.options].map((option) => option.text)).toEqual(["Arc", "Safari", "Firefox"]);
    expect(await screen.findByText("Login found for mediaserver.unige.ch")).toBeTruthy();
    fireEvent.click(await browserSwitch());
    await waitFor(() => expect(screen.queryByRole("combobox", { name: "Browser" })).toBeNull());
  });

  it("saves the browser picked, and shows Rust's list again after it", async () => {
    login = BROWSER_LOGIN_ON;
    await openSettings();
    fireEvent.change(await browserPicker(), { target: { value: "firefox" } });
    expect(calls("choose_browser")).toEqual([{ id: "firefox" }]);
    expect(await screen.findByText("No login found for mediaserver.unige.ch")).toBeTruthy();
    const picker = await browserPicker();
    expect([picker.value, picker.options.length]).toEqual(["firefox", 3]);
  });

  it("says a browser that needs Full Disk Access needs it, never that it has no login", async () => {
    login = { ...BROWSER_LOGIN_ON, choice: { ...BROWSER_LOGIN_ON.choice!, chosen: "safari" } };
    fake.handlers.set("open_full_disk_access_settings", () => undefined);
    await openSettings();
    expect(await screen.findByText(/^Lectern can read Safari only with it\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open System Settings" }));
    expect(calls("open_full_disk_access_settings")).toHaveLength(1);
    await waitFor(() => expect(calls("site_logins")).toHaveLength(1));
    expect(screen.queryByText(/No login found/)).toBeNull();
  });

  it("says nothing about logins before the first lecture", async () => {
    login = BROWSER_LOGIN_ON;
    fake.handlers.set("site_logins", () => ({ site: null, loggedIn: [] }));
    await openSettings();
    await browserPicker();
    await waitFor(() => expect(calls("site_logins")).toHaveLength(1));
    expect(screen.queryByText(/login found/i)).toBeNull();
  });

  it("asks for a browser when the chosen one is gone, instead of showing another as chosen", async () => {
    login = { ...BROWSER_LOGIN_ON, choice: { ...BROWSER_LOGIN_ON.choice!, chosen: "opera" } };
    await openSettings();
    const picker = await browserPicker();
    expect(picker.selectedOptions[0].text).toBe("Choose one");
  });

  it("says the user still logs in inside Lectern when it can read no browser", async () => {
    login = { ...BROWSER_LOGIN_ON, choice: NO_BROWSERS };
    await openSettings();
    expect(await screen.findByText("Lectern found no browser it can read, so you log in inside Lectern.")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Browser" })).toBeNull();
  });

  it("says when the change was not saved, and shows what Rust still has", async () => {
    fake.handlers.set("use_browser_login", () => Promise.reject("disk"));
    await openSettings();
    fireEvent.click(await browserSwitch());
    expect((await screen.findByRole("alert")).textContent).toBe("Lectern could not save this change. Try again.");
    expect((await browserSwitch()).getAttribute("aria-checked")).toBe("false");
  });

  it("signs out of the logins made inside Lectern, and says when it could not", async () => {
    let fails = false;
    fake.handlers.set("sign_out_inside", () => {
      if (fails) throw new Error("the app's window is closed");
    });
    const group = await openSettings("Logins");
    expect(within(group).getByText("Kept on this computer only")).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: "Sign out" }));
    expect(await within(group).findByText("Signed out. The next lecture asks you to log in again.")).toBeTruthy();
    fails = true;
    fireEvent.click(within(group).getByRole("button", { name: "Sign out" }));
    expect((await within(group).findByRole("alert")).textContent).toMatch(/^Could not sign out: .*window is closed/);
  });
});

describe("Settings", () => {
  it("saves the default language, which the Transcribe screen then starts with", async () => {
    await openSettings();
    const picker = screen.getByLabelText("Spoken language") as HTMLSelectElement;
    expect(picker.value).toBe("en");
    fireEvent.change(picker, { target: { value: "fr" } });
    expect(invoke).toHaveBeenCalledWith("choose_language", { code: "fr" });
    await waitFor(() => expect(picker.value).toBe("fr"));
    navigate.goHome();
    await navigate.pasteLink();
    expect((screen.getByLabelText("Spoken language") as HTMLSelectElement).value).toBe("fr");
  });

  it("starts the Transcribe screen with the language saved before", async () => {
    general = { ...general, language: "de" };
    render(<App />);
    await navigate.pasteLink();
    expect((screen.getByLabelText("Spoken language") as HTMLSelectElement).value).toBe("de");
  });

  it("shows the output folder and that settings stay on the computer", async () => {
    await openSettings();
    expect(screen.getByText("~/Documents/Lectern Transcripts")).toBeTruthy();
    expect(screen.getByText("Settings are saved on this computer only.")).toBeTruthy();
  });

  it("changes the output folder through the dialog Rust opens", async () => {
    fake.handlers.set("choose_output_folder", () => (general = { ...general, outputFolder: "/Volumes/USB/Lectures" }));
    await openSettings();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(invoke).toHaveBeenCalledWith("choose_output_folder");
    expect(await screen.findByText("/Volumes/USB/Lectures")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says Lectern cannot use a folder Rust refused, and keeps the old one", async () => {
    fake.handlers.set("choose_output_folder", () => Promise.reject("cannot write in this folder: Permission denied"));
    await openSettings();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Lectern cannot use that folder. Choose a folder you can write to.",
    );
    expect(screen.getByText("~/Documents/Lectern Transcripts")).toBeTruthy();
  });

  it("changes nothing when the dialog is closed", async () => {
    fake.handlers.set("choose_output_folder", () => general);
    await openSettings();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("choose_output_folder"));
    expect(screen.getByText("~/Documents/Lectern Transcripts")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the downloaded media only once the user turns it on", async () => {
    await openSettings();
    const toggle = screen.getByRole("switch", { name: "Keep the recording" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("Deleted once the transcript is saved")).toBeTruthy();
    fireEvent.click(toggle);
    expect(invoke).toHaveBeenCalledWith("choose_keep_media", { keep: true });
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    expect(screen.getByText("Saved next to the transcript")).toBeTruthy();
  });

  it("has no output folder line when Rust could not give the settings", async () => {
    fake.handlers.delete("general_settings");
    await openSettings();
    expect(screen.queryByText("Save transcripts in")).toBeNull();
    expect((screen.getByLabelText("Spoken language") as HTMLSelectElement).value).toBe("en");
  });

  it("shows the installed speech model with its size", async () => {
    const group = await openSettings("App");
    expect(within(group).getByText("Installed, 1.6 GB")).toBeTruthy();
  });

  it("names the version without a check while updates are not set up", async () => {
    fake.handlers.set("check_update", () => ({ kind: "notSetUp" }));
    const group = await openSettings("App");
    await waitFor(() => expect(within(group).queryByRole("button", { name: "Check for updates" })).toBeNull());
    expect(within(group).getByText(`Lectern ${APP_VERSION}`)).toBeTruthy();
  });

  it("names the version, shows the check while it runs, and says what it found", async () => {
    let answer: () => unknown = () => ({ kind: "upToDate" });
    fake.handlers.set("check_update", () => answer());
    const group = await openSettings("App");
    expect(within(group).getByText(`Lectern ${APP_VERSION}`)).toBeTruthy();
    expect(await within(group).findByText("Up to date")).toBeTruthy();
    let fail: ((reason: unknown) => void) | undefined;
    answer = () => new Promise((_, reject) => (fail = reject));
    fireEvent.click(within(group).getByRole("button", { name: "Check for updates" }));
    expect(within(group).getByRole("status").textContent).toBe("Checking for updates…");
    expect(within(group).getByRole("button", { name: "Check for updates" }).hasAttribute("disabled")).toBe(true);
    await waitFor(() => expect(fail).toBeDefined());
    fail?.(new Error("no answer"));
    expect(await within(group).findByText(/^Lectern could not check for updates\. Something went wrong\./)).toBeTruthy();
    fake.handlers.set("open_plan_page", () => undefined);
    fireEvent.click(within(group).getByRole("button", { name: "Download from lecternstudy.com" }));
    expect(calls("open_plan_page")).toEqual([{ page: "download" }]);
    answer = () => ({ kind: "failed", problem: "offline" });
    fireEvent.click(within(group).getByRole("button", { name: "Try again" }));
    expect(
      await within(group).findByText("Lectern could not check for updates. Check your internet connection, then try again."),
    ).toBeTruthy();
    expect(within(group).queryByRole("button", { name: "Download from lecternstudy.com" })).toBeNull();
    answer = () => ({ kind: "available", version: "9.0.0" });
    fireEvent.click(within(group).getByRole("button", { name: "Try again" }));
    expect(await within(group).findByText("Lectern 9.0.0 is available")).toBeTruthy();
    expect(within(group).getByRole("button", { name: "Check again" })).toBeTruthy();
    fake.handlers.set("install_update", () => new Promise(() => undefined));
    fireEvent.click(within(group).getByRole("button", { name: "Install and restart" }));
    expect(calls("install_update")).toHaveLength(1);
    expect(within(group).getByRole("progressbar", { name: "Downloading Lectern 9.0.0" })).toBeTruthy();
    expect(within(group).getByRole("button", { name: "Check again" }).hasAttribute("disabled")).toBe(true);
  });

  it("opens an email to support, whose address stays in the row when the mail app does not open", async () => {
    let opens = true;
    fake.handlers.set("open_feedback_email", () => (opens ? undefined : Promise.reject("no mail app")));
    const group = await openSettings("App");
    expect(within(group).getByText("Feedback")).toBeTruthy();
    expect(within(group).getByText(`Problems and ideas are welcome at ${SUPPORT_EMAIL}.`)).toBeTruthy();
    const write = within(group).getByRole("button", { name: "Write to us" });
    fireEvent.click(write);
    await waitFor(() => expect(calls("open_feedback_email")).toHaveLength(1));
    expect(within(group).queryByRole("alert")).toBeNull();
    opens = false;
    fireEvent.click(write);
    expect((await within(group).findByRole("alert")).textContent).toBe(
      `Your mail app did not open. You can still write to ${SUPPORT_EMAIL}.`,
    );
    opens = true;
    fireEvent.click(write);
    await waitFor(() => expect(within(group).queryByRole("alert")).toBeNull());
  });

  it("opens the Privacy page, which leads back to Settings", async () => {
    render(<App />);
    await navigate.openSettings();
    const page = navigate.openPrivacy();
    expect(within(page).getByRole("heading", { name: "Privacy" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
  });
});
