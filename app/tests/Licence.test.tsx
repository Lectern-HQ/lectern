import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { LicenceView } from "../src/api/tauri";
import { ACTIVATION_OFFLINE, ALL_FREE_LEFT, KEY_REVOKED, NO_KEYCHAIN, plan, PLAN_ENDED, TOO_MANY_MACS } from "./answers";
import { calls, fake, invoke, type FakeChannel } from "./fakeTauri";
import { answerLicence, rust } from "./licenceFake";
import { openSettings, press } from "./navigate";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

beforeEach(answerLicence);

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** Opens the app on Settings' Licence tab. */
function openLicenceTab() {
  render(<App />);
  return openSettings("Licence");
}

describe("Settings, Licence", () => {
  it("shows the free lectures, refuses a key that does not check out and activates one that does", async () => {
    const panel = await openLicenceTab();
    expect(within(panel).getByText("2 of 3 left")).toBeTruthy();
    const field = within(panel).getByLabelText("Licence key");
    fireEvent.change(field, { target: { value: "bad.key" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Activate" }));
    const alert = await within(panel).findByRole("alert");
    expect(alert.textContent).toContain("This key is not valid.");
    expect(alert.textContent).toContain("Write to support@lecternstudy.com.");
    expect((field as HTMLInputElement).value).toBe("bad.key");
    fireEvent.change(field, { target: { value: "good.key" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Activate" }));
    expect(await within(panel).findByRole("heading", { name: "Yearly plan" })).toBeTruthy();
    expect(within(panel).getByText("Active")).toBeTruthy();
    expect(within(panel).getByText("sam@example.com")).toBeTruthy();
    expect(calls("activate_licence")).toEqual([{ key: "bad.key" }, { key: "good.key" }]);
  });

  it.each([
    ["is on 3 Macs already", TOO_MANY_MACS],
    ["was revoked", KEY_REVOKED],
    ["cannot be activated offline", ACTIVATION_OFFLINE],
  ])("says so and keeps the key in the field when Rust did not activate a key that %s", async (_case, refusal) => {
    fake.handlers.set("activate_licence", () => {
      throw refusal;
    });
    const panel = await openLicenceTab();
    const field = within(panel).getByLabelText("Licence key");
    fireEvent.change(field, { target: { value: "good.key" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Activate" }));
    const alert = await within(panel).findByRole("alert");
    expect(alert.textContent).toBe(`${refusal} Paid and still stuck? Write to support@lecternstudy.com.`);
    expect((field as HTMLInputElement).value).toBe("good.key");
    expect(within(panel).queryByRole("heading", { name: "Yearly plan" })).toBeNull();
  });

  it("says a plan renews, opens the manage page and removes the key after asking", async () => {
    rust.licence = { ...rust.licence, plan: plan() };
    const panel = await openLicenceTab();
    expect(await within(panel).findByText("Renews automatically. Valid until 19 March 2027.")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Manage or cancel your plan" }));
    expect(calls("open_plan_page")).toEqual([{ page: "manage" }]);
    fireEvent.click(within(panel).getByRole("button", { name: "Remove key" }));
    const dialog = screen.getByRole("alertdialog", { name: "Remove this key?" });
    expect(dialog.textContent).toContain("this computer is freed, so the key can be used on another");
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep key" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Remove key" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove key" }));
    expect(await within(panel).findByText("2 of 3 left")).toBeTruthy();
    expect(calls("remove_licence")).toHaveLength(1);
  });

  it("shows a Semester plan by its name, renewing like the others, with a manage link", async () => {
    rust.licence = { ...rust.licence, plan: plan({ plan: "semester" }) };
    const panel = await openLicenceTab();
    expect(await within(panel).findByRole("heading", { name: "Semester plan" })).toBeTruthy();
    expect(within(panel).getByText("Renews automatically. Valid until 19 March 2027.")).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Manage or cancel your plan" })).toBeTruthy();
  });

  it("says while renewing, and when the plan was not renewed", async () => {
    rust.licence = { ...rust.licence, plan: plan() };
    let renewed: (view: LicenceView) => void = () => {};
    fake.handlers.set("renew_licence", (args) => {
      (args.onAsking as FakeChannel<null>).onmessage(null);
      return new Promise((resolve) => (renewed = resolve));
    });
    const panel = await openLicenceTab();
    expect(await within(panel).findByText("Renewing your plan quietly. Valid until 19 March 2027.")).toBeTruthy();
    await act(async () => renewed({ ...rust.licence, notice: "notRenewed" }));
    expect(within(panel).getByText("Not renewed. Valid until 19 March 2027.")).toBeTruthy();
  });

  it("says nothing about renewing while Rust checks a key that is not due", async () => {
    rust.licence = { ...rust.licence, plan: plan() };
    fake.handlers.set("renew_licence", () => new Promise(() => {}));
    const panel = await openLicenceTab();
    expect(await within(panel).findByText("Renews automatically. Valid until 19 March 2027.")).toBeTruthy();
    expect(within(panel).queryByText(/Renewing your plan/)).toBeNull();
  });

  it("does not stay on renewing when Rust's word that it asks comes after its answer", async () => {
    rust.licence = { ...rust.licence, plan: plan() };
    fake.handlers.set("renew_licence", (args) => {
      setTimeout(() => (args.onAsking as FakeChannel<null>).onmessage(null), 0);
      return rust.licence;
    });
    const panel = await openLicenceTab();
    expect(await within(panel).findByText("Renews automatically. Valid until 19 March 2027.")).toBeTruthy();
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(within(panel).queryByText(/Renewing your plan/)).toBeNull();
  });

  it("says renewing until the last of two overlapping renewals has answered", async () => {
    const answers: Array<(view: LicenceView) => void> = [];
    fake.handlers.set("renew_licence", (args) => {
      (args.onAsking as FakeChannel<null>).onmessage(null);
      return new Promise((resolve) => answers.push(resolve));
    });
    const panel = await openLicenceTab();
    fireEvent.change(within(panel).getByLabelText("Licence key"), { target: { value: "good.key" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Activate" }));
    const renewing = "Renewing your plan quietly. Valid until 19 March 2027.";
    expect(await within(panel).findByText(renewing)).toBeTruthy();
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[0](rust.licence));
    expect(within(panel).getByText(renewing)).toBeTruthy();
    await act(async () => answers[1](rust.licence));
    expect(within(panel).getByText("Renews automatically. Valid until 19 March 2027.")).toBeTruthy();
  });

  it("says to write to support when the licence service could not renew the plan", async () => {
    rust.licence = { ...rust.licence, plan: plan(), notice: "needsSupport" };
    const panel = await openLicenceTab();
    expect(
      await within(panel).findByText("Could not be renewed. Write to support@lecternstudy.com. Valid until 19 March 2027."),
    ).toBeTruthy();
  });

  it("says Lectern needs the Keychain instead of a count when it cannot be read", async () => {
    rust.licence = { ...rust.licence, ...NO_KEYCHAIN };
    const panel = await openLicenceTab();
    expect(within(panel).getByText("Needs Keychain access")).toBeTruthy();
    expect(within(panel).queryByText("0 of 3 left")).toBeNull();
    expect(within(panel).getByText(/choose Always Allow when your Mac asks/)).toBeTruthy();
    rust.licence = { ...rust.licence, ...ALL_FREE_LEFT };
    press(within(panel).getByRole("button", { name: "Try again" }));
    expect(await within(panel).findByText("3 of 3 left")).toBeTruthy();
    expect(document.activeElement).toBe(within(panel).getByRole("heading", { name: "Free lectures" }));
  });

  it("asks Rust once while a Try again is under way", async () => {
    rust.licence = { ...rust.licence, ...NO_KEYCHAIN };
    const panel = await openLicenceTab();
    let answer: (view: LicenceView) => void = () => {};
    fake.handlers.set("licence_status", () => new Promise((resolve) => (answer = resolve)));
    const button = within(panel).getByRole("button", { name: "Try again" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(calls("licence_status")).toHaveLength(2);
    expect(button.getAttribute("aria-busy")).toBe("true");
    await act(async () => answer({ ...rust.licence, ...ALL_FREE_LEFT }));
    expect(within(panel).getByText("3 of 3 left")).toBeTruthy();
  });

  it("on the Plans screen, says how to give access to the Keychain, with Try again", async () => {
    rust.licence = { ...rust.licence, ...NO_KEYCHAIN };
    const panel = await openLicenceTab();
    fireEvent.click(within(panel).getByRole("button", { name: "See plans" }));
    const plans = screen.getByRole("region", { name: "Choose a plan" });
    expect(within(plans).getByText(/Lectern needs access to the Keychain to count your free lectures\./)).toBeTruthy();
    expect(within(plans).getByText(/choose Always Allow when your Mac asks/)).toBeTruthy();
    expect(within(plans).queryByText(/free lectures are used/)).toBeNull();
    rust.licence = { ...rust.licence, ...ALL_FREE_LEFT };
    press(within(plans).getByRole("button", { name: "Try again" }));
    expect(await within(plans).findByText(/3 of 3 free lectures left\./)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Choose a plan" }));
  });

  it("after a plan ended, offers the plans and a field for a new key", async () => {
    rust.licence = PLAN_ENDED;
    const panel = await openLicenceTab();
    expect(await within(panel).findByText("Ended")).toBeTruthy();
    expect(
      within(panel).getByText(
        "Your plan ended on 19 March 2027. Lectern is back on the free lectures, and they are used. Your transcripts stay yours and stay open.",
      ),
    ).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Enter a new key" }));
    expect(within(panel).getByLabelText("New licence key")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "See plans" }));
    expect(screen.getByRole("heading", { name: "Choose a plan" })).toBeTruthy();
  });

  it("says so when Rust could not read the licence", async () => {
    fake.handlers.delete("licence_status");
    fake.handlers.delete("renew_licence");
    const panel = await openLicenceTab();
    expect(within(panel).getByText(/could not read its licence/)).toBeTruthy();
  });
});

/** Opens the app on the Plans page, from Settings' Licence tab; its region is named `title`. */
async function openPlans(title = "Choose a plan") {
  const panel = await openLicenceTab();
  fireEvent.click(await within(panel).findByRole("button", { name: /^See (your plan|plans)$/ }));
  return screen.findByRole("region", { name: title });
}

/** The card of the plan `name` on the Plans screen. */
const planCard = (name: string) => screen.getByRole("heading", { name }).closest("li")!;

describe("Plans", () => {
  it("opens each plan's payment page through Rust, and leads back to the key field", async () => {
    const panel = await openLicenceTab();
    fireEvent.click(within(panel).getByRole("button", { name: "See plans" }));
    const plans = screen.getByRole("region", { name: "Choose a plan" });
    expect(within(plans).getByText(/2 of 3 free lectures left\./)).toBeTruthy();
    expect(within(plans).getByText("Best value")).toBeTruthy();
    expect(within(plans).getByText(/No VAT is charged/)).toBeTruthy();
    for (const name of ["Buy monthly", "Buy semester", "Buy yearly"]) {
      fireEvent.click(within(plans).getByRole("button", { name }));
    }
    expect(calls("open_plan_page")).toEqual([{ page: "monthly" }, { page: "semester" }, { page: "yearly" }]);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Licence" }));
    fireEvent.click(screen.getByRole("button", { name: "See plans" }));
    fireEvent.click(screen.getByRole("button", { name: "Enter your key" }));
    expect(screen.getByRole("tab", { name: "Licence" }).getAttribute("aria-selected")).toBe("true");
  });

  it("gives each plan its long note for the card and its short one for the row, and Buy its name", async () => {
    await openPlans();
    for (const [name, long, short] of [
      ["Monthly", "Pay month by month and stop whenever you like.", "Stop whenever you like"],
      ["Semester", "€8.33 a month, saves €10. One payment covers a whole semester.", "€8.33 a month, saves €10"],
      ["Yearly", "€7.50 a month, saves €30.", "€7.50 a month, saves €30"],
    ]) {
      expect(within(planCard(name)).getByText(long)).toBeTruthy();
      expect(within(planCard(name)).getByText(short)).toBeTruthy();
      expect(within(planCard(name)).getByRole("button", { name: `Buy ${name.toLowerCase()}` })).toBeTruthy();
    }
  });

  it("with a Yearly plan, shows Your plan with its end date and Manage, and nothing to buy", async () => {
    rust.licence = { ...rust.licence, plan: plan({ plan: "yearly" }) };
    const plans = await openPlans("Your plan");
    expect(within(plans).getByText("Your transcripts stay yours, with or without a plan.")).toBeTruthy();
    expect(within(plans).getByRole("heading", { name: "Yearly" })).toBeTruthy();
    expect(within(plans).getByText("Active")).toBeTruthy();
    expect(within(plans).getByText("Active until 19 March 2027.")).toBeTruthy();
    expect(within(plans).getByText(/^Your plan renews on its own, and Lectern renews it quietly\. You can stop it/)).toBeTruthy();
    expect(within(plans).getByText("Opens your billing page on Stripe in your browser.")).toBeTruthy();
    expect(within(plans).getByText("Anything about a payment? Write to support@lecternstudy.com.")).toBeTruthy();
    expect(within(plans).getByText(/No VAT is charged/)).toBeTruthy();
    expect(within(plans).queryAllByRole("button", { name: /^Buy/ })).toEqual([]);
    expect(screen.queryByRole("region", { name: "Choose a plan" })).toBeNull();
    fireEvent.click(within(plans).getByRole("button", { name: "Manage your plan" }));
    expect(calls("open_plan_page")).toEqual([{ page: "manage" }]);
    fireEvent.click(within(plans).getByRole("button", { name: "Settings, Licence" }));
    expect(screen.getByRole("tab", { name: "Licence" }).getAttribute("aria-selected")).toBe("true");
  });

  it.each([
    [
      "notRenewed",
      "Your plan will not renew: it was cancelled, or a payment failed. It keeps working until the end date. To keep it, open Manage your plan.",
    ],
    [
      "needsSupport",
      "Lectern could not renew your plan. It keeps working until the end date. Write to support@lecternstudy.com and we will put it right.",
    ],
    ["connectToRenew", /^Your plan renews on its own, and Lectern renews it quietly\./],
  ] as const)("with the notice %s, says on Your plan how the plan goes on, keeping its end date and Manage", async (notice, body) => {
    rust.licence = { ...rust.licence, plan: plan(), notice };
    const plans = await openPlans("Your plan");
    expect(within(plans).getByText("Active until 19 March 2027.")).toBeTruthy();
    expect(within(plans).getByText(body)).toBeTruthy();
    expect(within(plans).getByRole("button", { name: "Manage your plan" })).toBeTruthy();
  });

  it("with a Semester plan, shows Your plan with its end date and Manage", async () => {
    rust.licence = { ...rust.licence, plan: plan({ plan: "semester" }) };
    const plans = await openPlans("Your plan");
    expect(within(plans).getByRole("heading", { name: "Semester" })).toBeTruthy();
    expect(within(plans).getByText("Active until 19 March 2027.")).toBeTruthy();
    expect(within(plans).getAllByRole("button").map((button) => button.textContent)).toEqual(["Manage your plan", "Settings, Licence"]);
  });

  it("after a plan ended, offers every plan and the key field as without a plan", async () => {
    rust.licence = PLAN_ENDED;
    const plans = await openPlans();
    expect(await within(plans).findByText(/Your 3 free lectures are used\./)).toBeTruthy();
    expect(within(plans).queryByText("Your plan")).toBeNull();
    expect(within(plans).getAllByRole("button", { name: /^Buy/ })).toHaveLength(3);
    expect(within(plans).getByRole("button", { name: "Enter your key" })).toBeTruthy();
  });
});
