import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { LicenceView } from "../src/api/tauri";
import { ACTIVATION_OFFLINE, ALL_FREE_LEFT, FREE_USED, KEY_REVOKED, NO_KEYCHAIN, plan, PLAN_ENDED, TOO_MANY_MACS } from "./answers";
import { calls, fake, invoke, type FakeChannel } from "./fakeTauri";
import { answerLicence, rust } from "./licenceFake";
import { goHome, KEY_FIELD, openSettings, press } from "./navigate";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

beforeEach(answerLicence);

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** Opens the app on Settings; returns its Plan group. */
function openPlanGroup() {
  render(<App />);
  return openSettings("Plan");
}

/** Opens the app on the Plans page, through Settings' Add licence key; returns the page. */
async function openPlans(button = "Add licence key") {
  const group = await openPlanGroup();
  fireEvent.click(await within(group).findByRole("button", { name: button }));
  return screen.getByRole("main");
}

/** Types `key` in the key field of the Plans page and presses Activate; returns the field. */
function enterKey(page: HTMLElement, key: string) {
  const field = within(page).getByLabelText<HTMLInputElement>(KEY_FIELD);
  fireEvent.change(field, { target: { value: key } });
  fireEvent.click(within(page).getByRole("button", { name: "Activate" }));
  return field;
}

describe("Settings, Plan", () => {
  it("counts the free lectures left, with the way to the plans", async () => {
    const group = await openPlanGroup();
    expect(await within(group).findByText("2 of 3 left. After that, Lectern needs a plan.")).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: "See plans" }));
    expect(screen.getByRole("heading", { name: "Choose a plan" })).toBeTruthy();
  });

  it("says the free lectures are used once none is left", async () => {
    rust.licence = FREE_USED;
    const group = await openPlanGroup();
    expect(await within(group).findByText("All 3 are used. Lectern needs a plan now.")).toBeTruthy();
  });

  it("says a plan renews, opens the manage page and removes the key only after asking", async () => {
    rust.licence = { ...rust.licence, plan: plan() };
    const group = await openPlanGroup();
    expect(await within(group).findByText("Yearly")).toBeTruthy();
    expect(within(group).getByText("Renews automatically. Valid until 19 March 2027.")).toBeTruthy();
    expect(within(group).getByText("Bought with sam@example.com")).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: "Manage" }));
    expect(calls("open_plan_page")).toEqual([{ page: "manage" }]);
    fireEvent.click(within(group).getByRole("button", { name: "Remove key" }));
    const dialog = screen.getByRole("alertdialog", { name: "Remove this key?" });
    expect(dialog.textContent).toContain(
      "Lectern goes back to the free lectures, and your key can be used on another computer. Your transcripts stay. You can add the key again later.",
    );
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(within(group).getByRole("button", { name: "Remove key" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep key" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(calls("remove_licence")).toEqual([]);
    fireEvent.click(within(group).getByRole("button", { name: "Remove key" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove key" }));
    expect(await within(group).findByText(/^2 of 3 left\./)).toBeTruthy();
    expect(calls("remove_licence")).toHaveLength(1);
    await waitFor(() => expect(document.activeElement).toBe(within(group).getByRole("heading", { name: "Plan" })));
  });

  it("says why the key could not be removed and keeps it, until a retry works", async () => {
    rust.licence = { ...rust.licence, plan: plan() };
    let answer: () => unknown = () => Promise.reject("the settings could not be saved: disk full");
    fake.handlers.set("remove_licence", () => answer());
    const group = await openPlanGroup();
    const remove = async () => {
      fireEvent.click(await within(group).findByRole("button", { name: "Remove key" }));
      fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove key" }));
    };
    await remove();
    expect((await within(group).findByRole("alert")).textContent).toBe(
      "Could not remove the key: the settings could not be saved: disk full",
    );
    expect(within(group).getByText(/^Bought with sam@example\.com/)).toBeTruthy();
    let finish: (licence: LicenceView) => void = () => undefined;
    answer = () => new Promise<LicenceView>((resolve) => (finish = resolve));
    await remove();
    expect(within(group).queryByRole("alert")).toBeNull();
    await act(async () => finish({ ...rust.licence, plan: null }));
    expect(within(group).getByRole("button", { name: "Add licence key" })).toBeTruthy();
    expect(within(group).queryByRole("alert")).toBeNull();
  });

  it("says while renewing, and when the plan was not renewed", async () => {
    rust.licence = { ...rust.licence, plan: plan() };
    let renewed: (view: LicenceView) => void = () => {};
    fake.handlers.set("renew_licence", (args) => {
      (args.onAsking as FakeChannel<null>).onmessage(null);
      return new Promise((resolve) => (renewed = resolve));
    });
    const group = await openPlanGroup();
    expect(await within(group).findByText("Renewing your plan quietly. Valid until 19 March 2027.")).toBeTruthy();
    await act(async () => renewed({ ...rust.licence, notice: "notRenewed" }));
    expect(within(group).getByText("Not renewed. Valid until 19 March 2027.")).toBeTruthy();
  });

  it("says nothing about renewing while Rust checks a key that is not due", async () => {
    rust.licence = { ...rust.licence, plan: plan({ plan: "semester" }) };
    fake.handlers.set("renew_licence", () => new Promise(() => {}));
    const group = await openPlanGroup();
    expect(await within(group).findByText("Semester")).toBeTruthy();
    expect(within(group).getByText("Renews automatically. Valid until 19 March 2027.")).toBeTruthy();
  });

  it("does not stay on renewing when Rust's word that it asks comes after its answer", async () => {
    rust.licence = { ...rust.licence, plan: plan() };
    fake.handlers.set("renew_licence", (args) => {
      setTimeout(() => (args.onAsking as FakeChannel<null>).onmessage(null), 0);
      return rust.licence;
    });
    const group = await openPlanGroup();
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(within(group).getByText("Renews automatically. Valid until 19 March 2027.")).toBeTruthy();
  });

  it("says to write to support when the licence service could not renew the plan", async () => {
    rust.licence = { ...rust.licence, plan: plan(), notice: "needsSupport" };
    const group = await openPlanGroup();
    expect(
      await within(group).findByText("Could not be renewed. Write to support@lecternstudy.com. Valid until 19 March 2027."),
    ).toBeTruthy();
  });

  it("says how to give access to the Keychain instead of a count, asks Rust once and keeps the focus", async () => {
    rust.licence = { ...rust.licence, ...NO_KEYCHAIN };
    const group = await openPlanGroup();
    expect(await within(group).findByText(/choose Always Allow when your Mac asks/)).toBeTruthy();
    expect(within(group).queryByText(/of 3 left/)).toBeNull();
    let answer: (view: LicenceView) => void = () => {};
    fake.handlers.set("licence_status", () => new Promise((resolve) => (answer = resolve)));
    const button = within(group).getByRole("button", { name: "Try again" });
    press(button);
    fireEvent.click(button);
    expect(calls("licence_status")).toHaveLength(2);
    expect(button.getAttribute("aria-busy")).toBe("true");
    await act(async () => answer({ ...rust.licence, ...ALL_FREE_LEFT }));
    expect(within(group).getByText(/^3 of 3 left\./)).toBeTruthy();
    expect(document.activeElement).toBe(within(group).getByRole("heading", { name: "Plan" }));
  });

  it("after a plan ended, offers the plans, a new key and removing the old one", async () => {
    rust.licence = { ...PLAN_ENDED, freeLeft: 1 };
    const group = await openPlanGroup();
    expect(await within(group).findByText("Yearly plan ended")).toBeTruthy();
    expect(
      within(group).getByText(
        "It ended on 19 March 2027. You are back on the free lectures, 1 of 3 left. Your transcripts stay yours.",
      ),
    ).toBeTruthy();
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["See plans", "Add a new key", "Remove key"]);
    fireEvent.click(within(group).getByRole("button", { name: "Add a new key" }));
    expect(screen.getByRole("heading", { name: "Choose a plan" })).toBeTruthy();
  });

  it("says so when Rust could not read the licence, and reads it again on Try again", async () => {
    fake.handlers.delete("licence_status");
    fake.handlers.delete("renew_licence");
    const group = await openPlanGroup();
    expect(await within(group).findByText(/could not read your licence/)).toBeTruthy();
    fake.handlers.set("licence_status", () => rust.licence);
    fireEvent.click(within(group).getByRole("button", { name: "Try again" }));
    expect(await within(group).findByText(/^2 of 3 left\./)).toBeTruthy();
  });
});

describe("Plans", () => {
  it("has the focus in the key field from Add licence key, and not from See plans", async () => {
    const page = await openPlans();
    expect(document.activeElement).toBe(within(page).getByLabelText(KEY_FIELD));
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("button", { name: "See plans" }));
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it("lists the plans in the design's order, each Buy opening its payment page through Rust", async () => {
    const page = await openPlans("See plans");
    expect(within(page).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "Yearly€7.50 a month, saves €30. Best value.€90a yearBuy",
      "Semester€8.33 a month, saves €10€50every 6 monthsBuy",
      "MonthlyStop whenever you like€10a monthBuy",
    ]);
    expect(within(page).getByText(/^You pay in your browser\. Plans renew until you stop them\. No VAT is charged/)).toBeTruthy();
    for (const name of ["Buy yearly", "Buy semester", "Buy monthly"]) {
      fireEvent.click(within(page).getByRole("button", { name }));
    }
    expect(calls("open_plan_page")).toEqual([{ page: "yearly" }, { page: "semester" }, { page: "monthly" }]);
  });

  it("refuses a key that does not check out, then shows the plan of one that does in Settings", async () => {
    const page = await openPlans();
    const field = enterKey(page, "bad.key");
    const message = await within(page).findByRole("alert");
    expect(message.textContent).toBe(
      "This key is not valid. Check that you copied all of it, then try again. Paid and still stuck? Write to support@lecternstudy.com.",
    );
    expect([field.value, field.getAttribute("aria-invalid")]).toEqual(["bad.key", "true"]);
    expect(field.getAttribute("aria-describedby")).toBe(message.id);
    expect(document.activeElement).toBe(field);
    enterKey(page, "good.key");
    const group = await screen.findByRole("region", { name: "Plan" });
    expect(within(group).getByText("Bought with sam@example.com")).toBeTruthy();
    expect(document.activeElement).toBe(within(group).getByRole("heading", { name: "Plan" }));
    expect(calls("activate_licence")).toEqual([{ key: "bad.key" }, { key: "good.key" }]);
    goHome();
    expect(screen.getByLabelText("Lecture link")).toBeTruthy();
  });

  it("shows in Settings that the plan of an accepted key has ended", async () => {
    const page = await openPlans();
    fake.handlers.set("activate_licence", () => (rust.licence = PLAN_ENDED));
    enterKey(page, "old.key");
    const group = await screen.findByRole("region", { name: "Plan" });
    expect(within(group).getByText("Yearly plan ended")).toBeTruthy();
  });

  it("asks for a key when the field is empty, and sends nothing", async () => {
    const page = await openPlans();
    const field = enterKey(page, "  ");
    expect(within(page).getByRole("alert").textContent).toBe("Paste your key first.");
    expect(document.activeElement).toBe(field);
    expect(calls("activate_licence")).toEqual([]);
  });

  it("stops saying what was wrong once the key in the field changes", async () => {
    const page = await openPlans();
    const field = enterKey(page, "");
    for (const key of ["bad.key", "good.key"]) {
      expect((await within(page).findByRole("alert")).textContent).toBeTruthy();
      expect(field.getAttribute("aria-invalid")).toBe("true");
      fireEvent.change(field, { target: { value: key } });
      expect(within(page).queryByRole("alert")).toBeNull();
      expect([field.value, field.hasAttribute("aria-invalid")]).toEqual([key, false]);
      if (key === "bad.key") fireEvent.click(within(page).getByRole("button", { name: "Activate" }));
    }
  });

  it("says so while Rust checks the key, and asks once", async () => {
    fake.handlers.set("activate_licence", () => new Promise(() => {}));
    const page = await openPlans();
    enterKey(page, "good.key");
    expect(within(page).getByRole("status").textContent).toBe("Checking your key…");
    expect(within(page).getByLabelText(KEY_FIELD).hasAttribute("aria-describedby")).toBe(false);
    expect(within(page).getByRole("button", { name: "Activate" }).hasAttribute("disabled")).toBe(true);
  });

  it.each([
    ["is on 3 computers already", TOO_MANY_MACS],
    ["was revoked", KEY_REVOKED],
    ["cannot be activated offline", ACTIVATION_OFFLINE],
  ])("says so and keeps the key in the field when Rust did not activate a key that %s", async (_case, refusal) => {
    fake.handlers.set("activate_licence", () => {
      throw refusal;
    });
    const page = await openPlans();
    const field = enterKey(page, "good.key");
    expect((await within(page).findByRole("alert")).textContent).toBe(
      `${refusal} Paid and still stuck? Write to support@lecternstudy.com.`,
    );
    expect(field.value).toBe("good.key");
  });

  it("offers nothing to buy once a renewal makes the plan active again", async () => {
    rust.licence = PLAN_ENDED;
    let renewed: (view: LicenceView) => void = () => {};
    fake.handlers.set("renew_licence", () => new Promise((resolve) => (renewed = resolve)));
    const page = await openPlans("See plans");
    expect(within(page).getAllByRole("button", { name: /^Buy/ })).toHaveLength(3);
    await act(async () => renewed({ ...rust.licence, plan: plan() }));
    expect(screen.queryByRole("button", { name: /^Buy/ })).toBeNull();
    expect(screen.getByRole("region", { name: "Plan" })).toBeTruthy();
  });

  it("says renewing until the last of two overlapping renewals has answered", async () => {
    const answers: Array<(view: LicenceView) => void> = [];
    fake.handlers.set("renew_licence", (args) => {
      (args.onAsking as FakeChannel<null>).onmessage(null);
      return new Promise((resolve) => answers.push(resolve));
    });
    enterKey(await openPlans(), "good.key");
    const renewing = "Renewing your plan quietly. Valid until 19 March 2027.";
    expect(await screen.findByText(renewing)).toBeTruthy();
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[0](rust.licence));
    expect(screen.getByText(renewing)).toBeTruthy();
    await act(async () => answers[1](rust.licence));
    expect(screen.getByText("Renews automatically. Valid until 19 March 2027.")).toBeTruthy();
  });
});
