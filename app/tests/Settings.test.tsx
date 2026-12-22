import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { BrowserChoice, GeneralSettings } from "../src/api/tauri";
import { APP_VERSION } from "../src/job/messages";
import { GENERAL, MODELS_INSTALLED, NOT_A_LINK } from "./answers";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** What the fake Rust side holds; each test starts from these. */
let choice: BrowserChoice;
let general: GeneralSettings;

beforeEach(() => {
  choice = {
    chosen: "safari",
    browsers: [
      { id: "arc", name: "Arc", keychain: true, fullDiskAccess: false, inside: false },
      { id: "safari", name: "Safari", keychain: false, fullDiskAccess: true, inside: false },
    ],
    guess: "safari",
  };
  general = GENERAL;
  fake.handlers.clear();
  fake.handlers.set("model_status", () => MODELS_INSTALLED);
  fake.handlers.set("watch_quit", () => undefined);
  fake.handlers.set("check_link", () => NOT_A_LINK);
  fake.handlers.set("browsers", () => choice);
  fake.handlers.set("choose_browser", (args) => (choice = { ...choice, chosen: args.id as string }));
  fake.handlers.set("general_settings", () => general);
  fake.handlers.set("choose_language", (args) => (general = { ...general, language: args.code as string }));
  fake.handlers.set("choose_keep_media", (args) => (general = { ...general, keepMedia: args.keep as boolean }));
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** Opens the app on Settings, on `tab` if given. */
async function openSettings(tab?: string) {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
  expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
  if (tab) fireEvent.click(screen.getByRole("tab", { name: tab }));
}

function radio(name: string) {
  return screen.getByRole("radio", { name: new RegExp(`^${name}`) }) as HTMLInputElement;
}

describe("Settings", () => {
  it("changes the browser through Rust and still shows it after going back and forth", async () => {
    await openSettings("Browser");
    expect(radio("Safari").checked).toBe(true);
    fireEvent.click(radio("Arc"));
    expect(invoke).toHaveBeenCalledWith("choose_browser", { id: "arc" });
    await waitFor(() => expect(radio("Arc").checked).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Transcribe" }));
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("tab", { name: "Browser" }));
    expect(radio("Arc").checked).toBe(true);
  });

  it("says which browsers have a login for the last site", async () => {
    fake.handlers.set("site_logins", () => ({ site: "mediaserver.unige.ch", loggedIn: ["arc"] }));
    await openSettings("Browser");
    expect(await screen.findByText("Last site: mediaserver.unige.ch")).toBeTruthy();
    expect(radio("Arc").closest("label")?.textContent).toContain("Login found for mediaserver.unige.ch");
    expect(radio("Safari").closest("label")?.textContent).toContain("No login for mediaserver.unige.ch");
  });

  it("shows no login lines before the first job", async () => {
    fake.handlers.set("site_logins", () => ({ site: null, loggedIn: [] }));
    await openSettings("Browser");
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("site_logins"));
    expect(screen.queryByText(/Login found|No login|Last site/)).toBeNull();
  });

  it("shows what Rust saved, not what was clicked", async () => {
    fake.handlers.set("choose_browser", () => choice);
    await openSettings("Browser");
    fireEvent.click(radio("Arc"));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("choose_browser", { id: "arc" }));
    expect(radio("Safari").checked).toBe(true);
  });

  it("keeps the old browser when the save fails", async () => {
    fake.handlers.set("choose_browser", () => Promise.reject(new Error("disk")));
    await openSettings("Browser");
    fireEvent.click(radio("Arc"));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("choose_browser", { id: "arc" }));
    expect(radio("Safari").checked).toBe(true);
  });

  it("saves the default language, which the Transcribe screen then starts with", async () => {
    await openSettings();
    const picker = screen.getByLabelText("Default transcript language") as HTMLSelectElement;
    expect(picker.value).toBe("en");
    fireEvent.change(picker, { target: { value: "fr" } });
    expect(invoke).toHaveBeenCalledWith("choose_language", { code: "fr" });
    await waitFor(() => expect(picker.value).toBe("fr"));
    fireEvent.click(screen.getByRole("button", { name: "Transcribe" }));
    expect((screen.getByLabelText("Transcript language") as HTMLSelectElement).value).toBe("fr");
  });

  it("starts the Transcribe screen with the language saved before", async () => {
    general = { ...general, language: "de" };
    render(<App />);
    expect(((await screen.findByLabelText("Transcript language")) as HTMLSelectElement).value).toBe("de");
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
    const toggle = screen.getByRole("switch", { name: /Keep the downloaded media/ }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.getByText(/^Off\. Lectern deletes the video and audio/)).toBeTruthy();
    fireEvent.click(toggle);
    expect(invoke).toHaveBeenCalledWith("choose_keep_media", { keep: true });
    await waitFor(() => expect(toggle.checked).toBe(true));
    expect(screen.getByText(/^On\. Lectern keeps the recording next to the transcript/)).toBeTruthy();
  });

  it("signs out of the logins made inside Lectern", async () => {
    let fails = false;
    fake.handlers.set("sign_out_inside", () => {
      if (fails) throw new Error("the app's window is closed");
    });
    await openSettings();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(invoke).toHaveBeenCalledWith("sign_out_inside");
    expect(await screen.findByText(/^Signed out\./)).toBeTruthy();
    fails = true;
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByText(/^Could not sign out: .*window is closed/)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Privacy" }));
    expect(screen.getByText(/the login you make inside Lectern, for the lecture's site only/)).toBeTruthy();
  });

  it("on Windows, says a Chromium browser's login is made inside Lectern, never read from it", async () => {
    choice = {
      chosen: "chrome",
      browsers: [
        { id: "chrome", name: "Google Chrome", keychain: false, fullDiskAccess: false, inside: true },
        { id: "firefox", name: "Firefox", keychain: false, fullDiskAccess: false, inside: false },
      ],
      guess: "chrome",
    };
    fake.handlers.set("site_logins", () => ({ site: "mediaserver.unige.ch", loggedIn: ["chrome"] }));
    await openSettings("Browser");
    await screen.findByText("Last site: mediaserver.unige.ch");
    const chrome = radio("Google Chrome").closest("label")?.textContent;
    expect(chrome).toContain("You log in to your lecture site inside Lectern");
    expect(chrome).not.toContain("Login found");
    expect(radio("Firefox").closest("label")?.textContent).toContain("No login for mediaserver.unige.ch");
    fireEvent.click(screen.getByRole("tab", { name: "Privacy" }));
    const panel = screen.getByRole("tabpanel", { name: "Privacy" });
    expect(within(panel).queryByText(/from Google Chrome/)).toBeNull();
    expect(within(panel).getByText(/the login you make inside Lectern, for the lecture's site only/)).toBeTruthy();
  });

  it("has no output folder line when Rust could not give the settings", async () => {
    fake.handlers.delete("general_settings");
    await openSettings();
    expect(screen.queryByText("Output folder")).toBeNull();
    expect((screen.getByLabelText("Default transcript language") as HTMLSelectElement).value).toBe("en");
  });

  it("says on the Privacy tab all that is read, kept and sent", async () => {
    await openSettings("Privacy");
    const linesUnder = (title: string) => {
      const card = screen.getByRole("heading", { name: title }).closest("section") as HTMLElement;
      return within(card).getAllByRole("listitem").map((line) => line.textContent);
    };
    expect(linesUnder("What Lectern reads and keeps")).toEqual([
      "The link you paste.",
      "Which browsers have a login for the lecture's site, not the login itself.",
      "When you transcribe, the login for that site only, from Safari, into a private file deleted right after the download.",
      "When Lectern does not or cannot read your browser's login, the login you make inside Lectern, for the lecture's site only.",
      "A login you make inside Lectern is kept on this computer until you sign out. So is the login page's own login.",
      "Sign out clears every login made inside Lectern.",
      "The name of the last lecture site.",
      "The folders your transcripts were saved in, to list them in History.",
      "Your licence key, which holds your email, saved on this computer.",
      "How many free lectures you used, the latest date it saw and a random id for this computer, kept in your Keychain.",
      "The licence id and dates of your newest key, kept there too, even after you remove the key.",
    ]);
    expect(linesUnder("What Lectern sends")).toEqual([
      "Never your passwords.",
      "Never the recording, the audio or the transcript.",
      "Your logins go only to the sites they belong to.",
      "The speech model is downloaded once from huggingface.co. Nothing about your lectures is sent.",
      "When it opens, Lectern looks for an update at lecternstudy.com. Nothing about you is sent.",
      "Activating a key sends its licence id and this computer's random id.",
      "If this computer is not counted yet, Lectern sends the same two ids when it opens.",
      "Removing or replacing a key sends its licence id and this computer's random id.",
      "Renewing your plan sends the licence id alone.",
      "Opening the Licence tab with a key saved sends the key, which holds your email, to list your computers.",
      "Removing another computer there sends the key and that computer's random id.",
      "The licence service keeps the licence id, the random ids and the dates, to count your computers.",
      "The licence service does not keep the key or your email.",
    ]);
    fireEvent.click(screen.getByRole("tab", { name: "General" }));
    expect(screen.getByRole("tab", { name: "General" }).getAttribute("aria-selected")).toBe("true");
  });

  it("is reached from the main screen's Change, next to the chosen browser's login", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Change" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
  });

  it("has no Updates card while updates are not set up", async () => {
    fake.handlers.set("check_update", () => ({ kind: "notSetUp" }));
    await openSettings();
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("check_update"));
    expect(screen.queryByRole("region", { name: "Updates" })).toBeNull();
  });

  it("names the version, shows the check while it runs, and says what it found", async () => {
    let answer: () => unknown = () => ({ kind: "upToDate" });
    fake.handlers.set("check_update", () => answer());
    await openSettings();
    const card = await screen.findByRole("region", { name: "Updates" });
    expect(await within(card).findByText(`Lectern ${APP_VERSION} is up to date.`)).toBeTruthy();
    expect(within(card).getByText(/^Last checked today at \d\d:\d\d\.$/)).toBeTruthy();
    let fail: ((reason: unknown) => void) | undefined;
    answer = () => new Promise((_, reject) => (fail = reject));
    fireEvent.click(within(card).getByRole("button", { name: "Check for updates" }));
    expect(within(card).getByRole("status").textContent).toBe("Checking for updates...");
    expect(within(card).getByRole("button", { name: "Check for updates" }).hasAttribute("disabled")).toBe(true);
    await waitFor(() => expect(fail).toBeDefined());
    fail?.(new Error("no answer"));
    expect(await within(card).findByText(/Lectern could not check for updates\. Something went wrong\./)).toBeTruthy();
    expect(within(card).queryByText(/Last checked/)).toBeNull();
    fake.handlers.set("open_plan_page", () => undefined);
    fireEvent.click(within(card).getByRole("button", { name: "Download from lecternstudy.com" }));
    expect(invoke).toHaveBeenCalledWith("open_plan_page", { page: "download" });
    answer = () => ({ kind: "failed", problem: "offline" });
    fireEvent.click(within(card).getByRole("button", { name: "Retry" }));
    const offline = "Lectern could not check for updates. Check your internet connection, then try again.";
    expect(await within(card).findByText(offline)).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Download from lecternstudy.com" })).toBeNull();
    answer = () => ({ kind: "available", version: "9.0.0" });
    fireEvent.click(within(card).getByRole("button", { name: "Retry" }));
    expect(await within(card).findByText(/Lectern 9\.0\.0 is available\./)).toBeTruthy();
    expect(within(card).getByText(`Lectern ${APP_VERSION}`)).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Check again" })).toBeTruthy();
    fake.handlers.set("install_update", () => new Promise(() => undefined));
    fireEvent.click(within(card).getByRole("button", { name: "Install and restart" }));
    expect(invoke).toHaveBeenCalledWith("install_update", expect.anything());
    expect(within(card).getByRole("progressbar", { name: "Update download" })).toBeTruthy();
  });

  it("shows the installed speech model with its size", async () => {
    await openSettings();
    const card = screen.getByRole("region", { name: "Speech model" });
    expect(card.textContent).toContain("Installed");
    expect(card.textContent).toContain("English, French, German, Italian. 1.6 GB, saved on this Mac only.");
  });

  it("says 'your browser' when Rust gives no browser list", async () => {
    fake.handlers.delete("browsers");
    await openSettings("Browser");
    expect(screen.getByText(/found no browser it can read/)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Privacy" }));
    expect(screen.getByText(/from your browser, into a private file/)).toBeTruthy();
  });
});
