import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import { FREE_LIMIT, MACS_OFFLINE, ONE_MAC, plan, TWO_MACS } from "./answers";
import { calls, fake, invoke } from "./fakeTauri";
import { answerLicence, rust } from "./licenceFake";
import { openSettings } from "./navigate";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** The machine id of the other computer in {@link TWO_MACS}. */
const OTHER = TWO_MACS.macs[1].machineId;

/** The name of the button that removes it. */
const REMOVE_OTHER = "Remove the computer activated on 27 September 2026";

beforeEach(() => {
  answerLicence();
  rust.licence = { ...rust.licence, plan: plan() };
  fake.handlers.set("free_mac", () => ONE_MAC);
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** Opens Settings and returns the key's computers, before they are asked for. */
async function openComputers() {
  render(<App />);
  return within(await openSettings("Plan")).findByRole("group", { name: "Your computers" });
}

/** Opens Settings and presses Show your computers. */
async function showComputers() {
  const group = await openComputers();
  fireEvent.click(within(group).getByRole("button", { name: "Show your computers" }));
  return group;
}

/** Presses Remove beside the other computer and confirms. */
async function removeOther(group: HTMLElement) {
  fireEvent.click(await within(group).findByRole("button", { name: REMOVE_OTHER }));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove" }));
}

describe("Settings, Your computers", () => {
  it("sends the key only once the user asks to see the computers", async () => {
    const group = await openComputers();
    expect(within(group).getByText("See where your key is active. This sends your key to our licence service.")).toBeTruthy();
    expect(calls("licence_macs")).toEqual([]);
    fireEvent.click(within(group).getByRole("button", { name: "Show your computers" }));
    expect(within(group).getByRole("status").textContent).toBe("Loading your computers…");
    expect(document.activeElement).toBe(group);
    expect(await within(group).findByText("2 of 3 in use. You can remove 2 more this year.")).toBeTruthy();
    expect(within(group).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "This computerActivated 6 November 2026",
      "Another computerActivated 27 September 2026Remove",
    ]);
    expect(calls("licence_macs")).toHaveLength(1);
  });

  it("removes the other computer only after asking, and shows the list Rust returns", async () => {
    const group = await showComputers();
    fireEvent.click(await within(group).findByRole("button", { name: REMOVE_OTHER }));
    const dialog = screen.getByRole("alertdialog", { name: "Remove this computer?" });
    expect(dialog.textContent).toContain(
      "The computer activated on 27 September 2026 stops counting, so your key can be used on another one. You can do this 3 times a year. Lectern keeps working there until the key is removed on it.",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    expect(calls("free_mac")).toEqual([]);
    await removeOther(group);
    expect(await within(group).findByText("1 of 3 in use. You can remove 1 more this year.")).toBeTruthy();
    expect(calls("free_mac")).toEqual([{ machineId: OTHER }]);
    await waitFor(() => expect(document.activeElement).toBe(group));
  });

  it("says Rust's words when a removal is refused, and keeps the list", async () => {
    fake.handlers.set("free_mac", () => Promise.reject(FREE_LIMIT));
    const group = await showComputers();
    await removeOther(group);
    expect((await within(group).findByRole("alert")).textContent).toBe(FREE_LIMIT);
    expect(within(group).getAllByRole("listitem")).toHaveLength(2);
  });

  it.each([
    ["2027-09-27", "2 of 3 in use. No removals left this year. You can remove another on 27 September 2027. Until then, remove the key on the computer itself: that does not count."],
    [null, "2 of 3 in use. No removals left this year. Remove the key on the computer itself instead: that does not count."],
  ])("says no removals are left and when the next one is (%s)", async (nextFreeOn, words) => {
    fake.handlers.set("licence_macs", () => ({ ...TWO_MACS, freesLeft: 0, nextFreeOn }));
    const group = await showComputers();
    expect(await within(group).findByText(words)).toBeTruthy();
    expect(within(group).getByRole("button", { name: REMOVE_OTHER }).hasAttribute("disabled")).toBe(true);
  });

  it("says why the computers could not be loaded, and loads them on Try again", async () => {
    fake.handlers.set("licence_macs", () => Promise.reject(MACS_OFFLINE));
    const group = await showComputers();
    expect((await within(group).findByRole("alert")).textContent).toBe(MACS_OFFLINE);
    fake.handlers.set("licence_macs", () => TWO_MACS);
    fireEvent.click(within(group).getByRole("button", { name: "Try again" }));
    expect(await within(group).findByText(/^2 of 3 in use\./)).toBeTruthy();
    expect(within(group).queryByRole("alert")).toBeNull();
  });
});
