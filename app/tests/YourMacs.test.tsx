import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import { FREE_LIMIT, MACS_OFFLINE, MODELS_INSTALLED, NO_PLAN, ONE_MAC, plan, TWO_MACS } from "./answers";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** The machine id of the other Mac in {@link TWO_MACS}. */
const OTHER = TWO_MACS.macs[1].machineId;

beforeEach(() => {
  const withKey = { ...NO_PLAN, plan: plan() };
  fake.handlers.clear();
  fake.handlers.set("model_status", () => MODELS_INSTALLED);
  fake.handlers.set("watch_quit", () => undefined);
  fake.handlers.set("licence_status", () => withKey);
  fake.handlers.set("renew_licence", () => withKey);
  fake.handlers.set("licence_macs", () => TWO_MACS);
  fake.handlers.set("free_mac", () => ONE_MAC);
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** The calls made to Rust under `command`, with their arguments. */
function calls(command: string) {
  return invoke.mock.calls.filter(([name]) => name === command).map(([, args]) => args);
}

/** Opens Settings' Licence tab and returns its Your Macs card once Rust listed the Macs. */
async function openYourMacs() {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
  fireEvent.click(screen.getByRole("tab", { name: "Licence" }));
  const panel = screen.getByRole("tabpanel", { name: "Licence" });
  return within(panel).getByRole("region", { name: "Your computers" });
}

describe("Settings, Licence, Your Macs", () => {
  it("lists the key's Macs with this Mac marked and Free only on the other", async () => {
    const card = await openYourMacs();
    expect(await within(card).findByRole("heading", { name: "Your computers (2 of 3)" })).toBeTruthy();
    const rows = within(card).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual(["This computer, activated 6 November 2026", "Activated 27 September 2026Free"]);
    expect(within(card).getAllByRole("button", { name: "Free" })).toHaveLength(1);
    expect(within(card).getByText("You can free 2 more computers this year. Removing the key on a computer frees it without counting.")).toBeTruthy();
    expect(calls("licence_macs")).toHaveLength(1);
  });

  it("frees the other Mac only after asking, and shows the list Rust returns", async () => {
    const card = await openYourMacs();
    fireEvent.click(await within(card).findByRole("button", { name: "Free" }));
    const dialog = screen.getByRole("alertdialog", { name: "Free this computer?" });
    expect(dialog.textContent).toContain("The computer activated on 27 September 2026 stops counting");
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    expect(calls("free_mac")).toEqual([]);
    fireEvent.click(within(card).getByRole("button", { name: "Free" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Free computer" }));
    expect(await within(card).findByRole("heading", { name: "Your computers (1 of 3)" })).toBeTruthy();
    expect(calls("free_mac")).toEqual([{ machineId: OTHER }]);
    expect(within(card).getByText(/You can free 1 more computer this year\./)).toBeTruthy();
  });

  it("says Rust's words when a free is refused, and keeps the list", async () => {
    fake.handlers.set("free_mac", () => Promise.reject(FREE_LIMIT));
    const card = await openYourMacs();
    fireEvent.click(await within(card).findByRole("button", { name: "Free" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Free computer" }));
    expect((await within(card).findByRole("alert")).textContent).toBe(FREE_LIMIT);
    expect(within(card).getByRole("heading", { name: "Your computers (2 of 3)" })).toBeTruthy();
  });

  it("says no frees are left and when the next one is", async () => {
    fake.handlers.set("licence_macs", () => ({ ...TWO_MACS, freesLeft: 0, nextFreeOn: "2027-09-27" }));
    const card = await openYourMacs();
    const line = "You cannot free more computers from here this year. You can free another on 27 September 2027. Removing the key on a computer frees it without counting.";
    expect(await within(card).findByText(line)).toBeTruthy();
    expect((within(card).getByRole("button", { name: "Free" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says without a date when Rust gives none", async () => {
    fake.handlers.set("licence_macs", () => ({ ...TWO_MACS, freesLeft: 0 }));
    const card = await openYourMacs();
    expect(await within(card).findByText(/^You cannot free more computers from here this year\. Removing/)).toBeTruthy();
  });

  it("says why the Macs could not be loaded, and loads them on Refresh", async () => {
    let answer: () => unknown = () => Promise.reject(MACS_OFFLINE);
    fake.handlers.set("licence_macs", () => answer());
    const card = await openYourMacs();
    expect(within(card).getByRole("status").textContent).toContain("Loading your computers");
    expect((await within(card).findByRole("alert")).textContent).toBe(MACS_OFFLINE);
    expect(within(card).getByRole("heading", { name: "Your computers" })).toBeTruthy();
    answer = () => TWO_MACS;
    fireEvent.click(within(card).getByRole("button", { name: "Refresh" }));
    expect(await within(card).findByRole("heading", { name: "Your computers (2 of 3)" })).toBeTruthy();
    expect(within(card).queryByRole("alert")).toBeNull();
  });

  it("asks Rust once while a question is under way", async () => {
    let answered: (view: unknown) => void = () => {};
    fake.handlers.set("licence_macs", () => new Promise((resolve) => (answered = resolve)));
    const card = await openYourMacs();
    const refresh = within(card).getByRole("button", { name: "Refresh" });
    expect((refresh as HTMLButtonElement).disabled).toBe(true);
    answered(TWO_MACS);
    expect(await within(card).findByRole("heading", { name: "Your computers (2 of 3)" })).toBeTruthy();
    expect(calls("licence_macs")).toHaveLength(1);
  });

  it("is not shown without a key", async () => {
    fake.handlers.set("licence_status", () => NO_PLAN);
    fake.handlers.set("renew_licence", () => NO_PLAN);
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("tab", { name: "Licence" }));
    await screen.findByText("2 of 3 left");
    expect(screen.queryByRole("region", { name: "Your computers" })).toBeNull();
    expect(calls("licence_macs")).toEqual([]);
  });
});
