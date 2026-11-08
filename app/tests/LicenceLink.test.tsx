import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { LicenceView, LinkKey } from "../src/api/tauri";
import { MODELS_INSTALLED, NO_PLAN, plan, TOO_MANY_MACS, USABLE_LINK } from "./answers";
import { fake, invoke } from "./fakeTauri";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** The key a link opened, as Rust sends it. */
const LINK_KEY: LinkKey = { id: 1, plan: "lifetime", email: "elodie@example.com", replaces: false };

/** What the fake Rust side says about the licence. */
let licence: LicenceView;

beforeEach(() => {
  licence = NO_PLAN;
  fake.handlers.clear();
  fake.handlers.set("model_status", () => MODELS_INSTALLED);
  fake.handlers.set("watch_quit", () => undefined);
  fake.handlers.set("watch_licence_links", () => undefined);
  fake.handlers.set("cancel_link", () => undefined);
  fake.handlers.set("check_link", () => USABLE_LINK);
  fake.handlers.set("licence_status", () => licence);
  fake.handlers.set("renew_licence", () => licence);
  fake.handlers.set("activate_link", () => (licence = { ...licence, plan: plan({ plan: "lifetime", expires: null, renews: false }) }));
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** The calls made to Rust under `command`, with their arguments. */
function calls(command: string) {
  return invoke.mock.calls.filter(([name]) => name === command).map(([, args]) => args);
}

/** Opens the app and sends `key` once the window listens for links, as Rust does. */
async function openWithLink(key = LINK_KEY) {
  render(<App />);
  await waitFor(() => expect(calls("watch_licence_links")).toHaveLength(1));
  act(() => fake.sendLink(key));
  return screen.findByRole("alertdialog", { name: "Activate this licence?" });
}

describe("a key from a lectern:// link", () => {
  it("is asked about with its plan and email, and Cancel drops it", async () => {
    const dialog = await openWithLink();
    expect(dialog.textContent).toContain("A link opened Lectern with a Lifetime licence for elodie@example.com. Activate it only if you bought it.");
    expect(dialog.textContent).not.toContain("replaces");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(calls("cancel_link")).toEqual([{ id: 1 }]);
    expect(calls("activate_link")).toEqual([]);
  });

  it("says when it replaces the saved key, and a newer link replaces the question", async () => {
    const dialog = await openWithLink({ ...LINK_KEY, replaces: true });
    expect(dialog.textContent).toContain("It replaces the key saved on this Mac.");
    act(() => fake.sendLink({ ...LINK_KEY, id: 2, email: "sam@example.com" }));
    expect(dialog.textContent).toContain("for sam@example.com.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Activate" }));
    await waitFor(() => expect(calls("activate_link")).toEqual([{ id: 2 }]));
  });

  it("shows Licence activated on the main screen after Activate, until dismissed", async () => {
    const dialog = await openWithLink();
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Activate" }));
    const banner = await screen.findByText("Licence activated");
    const status = banner.closest<HTMLElement>("[role=status]")!;
    expect(status.textContent).toContain("Your Lifetime plan for elodie@example.com is active on this Mac.");
    expect(screen.getByLabelText("Lecture link")).toBeTruthy();
    expect(calls("renew_licence").length).toBeGreaterThan(1);
    fireEvent.click(within(status).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Licence activated")).toBeNull();
  });

  it("says why Rust did not activate it, in the words a pasted key gets", async () => {
    fake.handlers.set("activate_link", () => Promise.reject(TOO_MANY_MACS));
    const dialog = await openWithLink();
    fireEvent.click(within(dialog).getByRole("button", { name: "Activate" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The licence was not activated");
    expect(alert.textContent).toContain(`${TOO_MANY_MACS} Paid and still stuck? Write to support@lecternstudy.com.`);
  });
});
