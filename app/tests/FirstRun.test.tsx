import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import { FIRST_RUN, MODELS_INSTALLED, MODELS_MISSING, NO_BROWSERS, NOT_A_LINK } from "./answers";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

beforeEach(() => {
  fake.handlers.clear();
  fake.handlers.set("model_status", () => MODELS_INSTALLED);
  fake.handlers.set("browsers", () => FIRST_RUN);
  // As Rust does: the saved choice comes back.
  fake.handlers.set("choose_browser", (args) => ({ ...FIRST_RUN, chosen: args.id as string }));
  fake.handlers.set("check_link", () => NOT_A_LINK);
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** Goes from the welcome screen to the browser list. */
async function toTheBrowserList() {
  render(<App />);
  expect(await screen.findByText("Everything stays on your computer.")).toBeTruthy();
  expect(screen.getByText("Step 1 of 4")).toBeTruthy();
  expect(screen.getByRole("img", { name: "Lectern" })).toBeTruthy();
  expect(screen.getByText("Download the speech model, once.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByRole("heading", { name: "Which browser do you watch your lectures in?" })).toBeTruthy();
}

function radio(name: string) {
  return screen.getByRole("radio", { name: new RegExp(`^${name}`) }) as HTMLInputElement;
}

describe("the first run", () => {
  it("selects the best guess, saves the choice, and explains the Keychain dialog", async () => {
    await toTheBrowserList();
    expect(radio("Safari").checked).toBe(true);
    expect(screen.getByText("Best guess")).toBeTruthy();
    fireEvent.click(radio("Dia"));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "macOS will ask for permission" })).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("choose_browser", { id: "dia" });
    expect(screen.getByText(/the key Dia keeps for your logins/)).toBeTruthy();
    expect(screen.getByRole("img", { name: /Drawing of the macOS dialog/ })).toBeTruthy();
    expect(
      screen.getByText("Drawn by macOS, not by Lectern. The number 2 appears only if macOS asks for your Mac password."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
  });

  it("says plainly what Full Disk Access allows, in the design's words", async () => {
    await toTheBrowserList();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Safari needs Full Disk Access" })).toBeTruthy();
    expect(screen.getByText("Step 3 of 4")).toBeTruthy();
    const allows = screen.getByRole("status");
    expect(allows.textContent).toBe(
      "What this allowsFull Disk Access lets an app read all your files, Mail and Messages included.",
    );
    expect(screen.queryByText(/macOS protects the login/)).toBeNull();
    expect(screen.getAllByRole("listitem").map((step) => step.textContent)).toEqual([
      "1Open System Settings, then Privacy & Security, then Full Disk Access.",
      "2Turn on Lectern.",
      "3Quit Lectern and open it again.",
    ]);
    expect(screen.getByText("If Lectern is not in the list, click + and choose Lectern in Applications.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open System Settings" })).toBeTruthy();
    expect(
      screen.getByText("Another browser is the simpler choice. Lectern can read its login without this permission."),
    ).toBeTruthy();
    expect(screen.queryByRole("img", { name: /Drawing/ })).toBeNull();
  });

  it("has Back, Choose another browser and Continue, both of the first going to the browser list", async () => {
    await toTheBrowserList();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Safari needs Full Disk Access" });
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Open System Settings",
      "Back",
      "Choose another browser",
      "Continue",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Choose another browser" }));
    expect(radio("Safari").checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Safari needs Full Disk Access" });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Which browser do you watch your lectures in?" })).toBeTruthy();
    expect(radio("Safari").checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText("Everything stays on your computer.")).toBeTruthy();
  });

  it("has only Back and Continue for a browser that needs the Keychain only", async () => {
    await toTheBrowserList();
    fireEvent.click(radio("Dia"));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "macOS will ask for permission" });
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Back", "Continue"]);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(radio("Dia").checked).toBe(true);
  });

  it("opens Full Disk Access in System Settings through Rust, never with a link", async () => {
    fake.handlers.set("open_full_disk_access_settings", () => undefined);
    await toTheBrowserList();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open System Settings" }));
    expect(invoke).toHaveBeenCalledWith("open_full_disk_access_settings");
    expect(screen.queryByText(/System Settings did not open/)).toBeNull();
  });

  it("says so in a short line when System Settings cannot be opened", async () => {
    fake.handlers.set("open_full_disk_access_settings", () => {
      throw "System Settings can be opened only on macOS";
    });
    await toTheBrowserList();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open System Settings" }));
    expect(
      await screen.findByText("System Settings did not open. Open it from the Apple menu, then follow the steps above."),
    ).toBeTruthy();
  });

  it("explains both for a browser that needs Full Disk Access and the Keychain", async () => {
    await toTheBrowserList();
    fireEvent.click(radio("Google Chrome"));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Google Chrome needs Full Disk Access" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "macOS will ask for permission" })).toBeTruthy();
    expect(screen.getByRole("img", { name: /Drawing of the macOS dialog/ })).toBeTruthy();
    expect(screen.getByText("Step 3 of 4")).toBeTruthy();
  });

  it("goes straight on for a browser that needs nothing", async () => {
    await toTheBrowserList();
    fireEvent.click(radio("Firefox"));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("choose_browser", { id: "firefox" });
  });

  it("ends with the speech model as step 4, without the sidebar", async () => {
    fake.handlers.set("model_status", () => ({ installed: false, downloadBytes: 1_625_000_000, freeBytes: null }));
    await toTheBrowserList();
    fireEvent.click(radio("Firefox"));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Download the speech model" })).toBeTruthy();
    expect(screen.getByText("Step 4 of 4")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Main" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Which browser do you watch your lectures in?" })).toBeTruthy();
    expect(radio("Firefox").checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Download the speech model" })).toBeTruthy();
  });

  it("keeps the permission step and step 4 once Rust has saved the choice", async () => {
    fake.handlers.set("model_status", () => MODELS_MISSING);
    await toTheBrowserList();
    fireEvent.click(radio("Dia"));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "macOS will ask for permission" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Download the speech model" })).toBeTruthy();
    expect(screen.getByText("Step 4 of 4")).toBeTruthy();
  });

  it("goes on even if the choice cannot be saved", async () => {
    fake.handlers.set("choose_browser", () => Promise.reject(new Error("disk")));
    await toTheBrowserList();
    fireEvent.click(radio("Firefox"));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
  });

  it("says so when no browser is installed, and keeps Continue off", async () => {
    fake.handlers.set("browsers", () => NO_BROWSERS);
    await toTheBrowserList();
    expect(screen.getByText(/found no browser it can read/)).toBeTruthy();
    expect(screen.getByText(/Install a browser such as Safari/)).toBeTruthy();
    expect(screen.queryByText("You can change this later in Settings.")).toBeNull();
    expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("is skipped once a browser was chosen", async () => {
    fake.handlers.set("browsers", () => ({ ...FIRST_RUN, chosen: "dia" }));
    render(<App />);
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
    expect(screen.queryByText("Everything stays on your computer.")).toBeNull();
  });
});
