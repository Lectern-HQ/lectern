import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { LicenceView } from "../src/api/tauri";
import { ACTIVATION_OFFLINE, ALL_FREE_LEFT, FREE_USED, KEY_REVOKED, LINK, MODELS_INSTALLED, NO_KEYCHAIN, NO_PLAN, plan, PLAN_ENDED, TOO_MANY_MACS, TWO_MACS, USABLE_LINK } from "./answers";
import { fake, invoke, type FakeChannel } from "./fakeTauri";
import { doneView } from "./jobViews";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** The design's words under a needs-a-plan title, with `choice` (`pick`, or `renew or buy`). */
const KEEPS_TRANSCRIPTS = (choice: string) =>
  new RegExp(
    `To transcribe this lecture, ${choice} a plan\\. Everything you have already transcribed stays here, and you can open it any time\\.`,
  );

/** What the fake Rust side says about the licence; each test starts with 2 free lectures left. */
let licence: LicenceView;

beforeEach(() => {
  licence = NO_PLAN;
  fake.handlers.clear();
  fake.handlers.set("model_status", () => MODELS_INSTALLED);
  fake.handlers.set("watch_quit", () => undefined);
  fake.handlers.set("check_link", () => USABLE_LINK);
  fake.handlers.set("licence_status", () => licence);
  fake.handlers.set("renew_licence", () => licence);
  fake.handlers.set("open_plan_page", () => undefined);
  fake.handlers.set("licence_macs", () => TWO_MACS);
  fake.handlers.set("remove_licence", () => (licence = { ...licence, plan: null }));
  fake.handlers.set("activate_licence", (args) => {
    if (args.key !== "good.key") throw "This key is not valid. Check that you copied all of it, then try again.";
    return (licence = { ...licence, mayTranscribe: true, plan: plan() });
  });
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** The calls made to Rust under `command`, with their arguments. */
function calls(command: string) {
  return invoke.mock.calls.filter(([name]) => name === command).map(([, args]) => args);
}

/** Focuses `button` as a click would, then clicks it. */
function press(button: HTMLElement) {
  button.focus();
  fireEvent.click(button);
}

/** The sidebar's entry `name`. */
function sidebar(name: string) {
  return within(screen.getByRole("navigation", { name: "Main" })).getByRole("button", { name });
}

/** Opens the app on Settings' Licence tab. */
async function openLicenceTab() {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
  fireEvent.click(screen.getByRole("tab", { name: "Licence" }));
  return screen.getByRole("tabpanel", { name: "Licence" });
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

  it("says a Monthly or Yearly plan renews, opens the manage page and removes the key after asking", async () => {
    licence = { ...licence, plan: plan() };
    const panel = await openLicenceTab();
    expect(await within(panel).findByText("Renews automatically. Valid until 19 March 2027.")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Manage or cancel your plan" }));
    expect(calls("open_plan_page")).toEqual([{ page: "manage" }]);
    fireEvent.click(within(panel).getByRole("button", { name: "Remove key" }));
    const dialog = screen.getByRole("alertdialog", { name: "Remove this key?" });
    expect(dialog.textContent).toContain("this Mac is freed, so the key can be used on another");
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep key" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Remove key" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove key" }));
    expect(await within(panel).findByText("2 of 3 left")).toBeTruthy();
    expect(calls("remove_licence")).toHaveLength(1);
  });

  it("shows a Lifetime plan without an end date or a manage link", async () => {
    licence = { ...licence, plan: plan({ plan: "lifetime", expires: null, renews: false }) };
    const panel = await openLicenceTab();
    expect(await within(panel).findByText("Never expires")).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Manage or cancel your plan" })).toBeNull();
  });

  it("says while renewing, and when the plan was not renewed", async () => {
    licence = { ...licence, plan: plan() };
    let renewed: (view: LicenceView) => void = () => {};
    fake.handlers.set("renew_licence", (args) => {
      (args.onAsking as FakeChannel<null>).onmessage(null);
      return new Promise((resolve) => (renewed = resolve));
    });
    const panel = await openLicenceTab();
    expect(await within(panel).findByText("Renewing your plan quietly. Valid until 19 March 2027.")).toBeTruthy();
    await act(async () => renewed({ ...licence, notice: "notRenewed" }));
    expect(within(panel).getByText("Not renewed. Valid until 19 March 2027.")).toBeTruthy();
  });

  it("says nothing about renewing while Rust checks a key that is not due", async () => {
    licence = { ...licence, plan: plan() };
    fake.handlers.set("renew_licence", () => new Promise(() => {}));
    const panel = await openLicenceTab();
    expect(await within(panel).findByText("Renews automatically. Valid until 19 March 2027.")).toBeTruthy();
    expect(within(panel).queryByText(/Renewing your plan/)).toBeNull();
  });

  it("does not stay on renewing when Rust's word that it asks comes after its answer", async () => {
    licence = { ...licence, plan: plan() };
    fake.handlers.set("renew_licence", (args) => {
      setTimeout(() => (args.onAsking as FakeChannel<null>).onmessage(null), 0);
      return licence;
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
    await act(async () => answers[0](licence));
    expect(within(panel).getByText(renewing)).toBeTruthy();
    await act(async () => answers[1](licence));
    expect(within(panel).getByText("Renews automatically. Valid until 19 March 2027.")).toBeTruthy();
  });

  it("says to write to support when the licence service could not renew the plan", async () => {
    licence = { ...licence, plan: plan(), notice: "needsSupport" };
    const panel = await openLicenceTab();
    expect(
      await within(panel).findByText("Could not be renewed. Write to support@lecternstudy.com. Valid until 19 March 2027."),
    ).toBeTruthy();
  });

  it("says Lectern needs the Keychain instead of a count when it cannot be read", async () => {
    licence = { ...licence, ...NO_KEYCHAIN };
    const panel = await openLicenceTab();
    expect(within(panel).getByText("Needs Keychain access")).toBeTruthy();
    expect(within(panel).queryByText("0 of 3 left")).toBeNull();
    expect(within(panel).getByText(/choose Always Allow when your Mac asks/)).toBeTruthy();
    licence = { ...licence, ...ALL_FREE_LEFT };
    press(within(panel).getByRole("button", { name: "Try again" }));
    expect(await within(panel).findByText("3 of 3 left")).toBeTruthy();
    expect(document.activeElement).toBe(within(panel).getByRole("heading", { name: "Free lectures" }));
  });

  it("asks Rust once while a Try again is under way", async () => {
    licence = { ...licence, ...NO_KEYCHAIN };
    const panel = await openLicenceTab();
    let answer: (view: LicenceView) => void = () => {};
    fake.handlers.set("licence_status", () => new Promise((resolve) => (answer = resolve)));
    const button = within(panel).getByRole("button", { name: "Try again" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(calls("licence_status")).toHaveLength(2);
    expect(button.getAttribute("aria-busy")).toBe("true");
    await act(async () => answer({ ...licence, ...ALL_FREE_LEFT }));
    expect(within(panel).getByText("3 of 3 left")).toBeTruthy();
  });

  it("on the Plans screen, says how to give access to the Keychain, with Try again", async () => {
    licence = { ...licence, ...NO_KEYCHAIN };
    const panel = await openLicenceTab();
    fireEvent.click(within(panel).getByRole("button", { name: "See plans" }));
    const plans = screen.getByRole("region", { name: "Choose a plan" });
    expect(within(plans).getByText(/Lectern needs access to the Keychain to count your free lectures\./)).toBeTruthy();
    expect(within(plans).getByText(/choose Always Allow when your Mac asks/)).toBeTruthy();
    expect(within(plans).queryByText(/free lectures are used/)).toBeNull();
    licence = { ...licence, ...ALL_FREE_LEFT };
    press(within(plans).getByRole("button", { name: "Try again" }));
    expect(await within(plans).findByText(/3 of 3 free lectures left\./)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Choose a plan" }));
  });

  it("after a plan ended, offers the plans and a field for a new key", async () => {
    licence = PLAN_ENDED;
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

/** Opens the app on the Plans screen, once the licence is loaded; its region is named `title`. */
async function openPlans(title = "Choose a plan") {
  render(<App />);
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("licence_status"));
  fireEvent.click(await screen.findByRole("button", { name: "Plans" }));
  return screen.findByRole("region", { name: title });
}

/** The card of the plan `name` on the Plans screen. */
const planCard = (name: string) => screen.getByRole("heading", { name }).closest("li")!;

describe("Plans", () => {
  it("lists Plans in the sidebar between History and Settings, and shows the plans there", async () => {
    render(<App />);
    const nav = await screen.findByRole("navigation", { name: "Main" });
    await within(nav).findByRole("button", { name: "Plans" });
    expect(within(nav).getAllByRole("button").map((entry) => entry.textContent)).toEqual([
      "Transcribe",
      "History",
      "Plans",
      "Settings",
    ]);
    fireEvent.click(sidebar("Plans"));
    const plans = screen.getByRole("region", { name: "Choose a plan" });
    expect(sidebar("Plans").getAttribute("aria-current")).toBe("page");
    expect(within(plans).queryByRole("button", { name: "Back" })).toBeNull();
    fireEvent.click(within(plans).getByRole("button", { name: "Buy yearly" }));
    expect(calls("open_plan_page")).toEqual([{ page: "yearly" }]);
  });

  it("opens each plan's payment page through Rust, marks Plans in the sidebar, and leads to the key field", async () => {
    const panel = await openLicenceTab();
    fireEvent.click(within(panel).getByRole("button", { name: "See plans" }));
    const plans = screen.getByRole("region", { name: "Choose a plan" });
    expect(sidebar("Plans").getAttribute("aria-current")).toBe("page");
    expect(within(plans).getByText(/2 of 3 free lectures left\./)).toBeTruthy();
    expect(within(plans).getByText("Best value")).toBeTruthy();
    expect(within(plans).getByText(/No VAT is charged/)).toBeTruthy();
    for (const name of ["Buy monthly", "Buy yearly", "Buy lifetime"]) {
      fireEvent.click(within(plans).getByRole("button", { name }));
    }
    expect(calls("open_plan_page")).toEqual([{ page: "monthly" }, { page: "yearly" }, { page: "lifetime" }]);
    fireEvent.click(sidebar("Settings"));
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
      ["Yearly", "€8.33 a month, saves €80.", "€8.33 a month, saves €80"],
      ["Lifetime", "Pay once. You get every update for as long as we make Lectern.", "Every update, no end date"],
    ]) {
      expect(within(planCard(name)).getByText(long)).toBeTruthy();
      expect(within(planCard(name)).getByText(short)).toBeTruthy();
      expect(within(planCard(name)).getByRole("button", { name: `Buy ${name.toLowerCase()}` })).toBeTruthy();
    }
  });

  it("with a Yearly plan, shows Your plan with its end date and Manage, and nothing to buy", async () => {
    licence = { ...licence, plan: plan({ plan: "yearly" }) };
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
    licence = { ...licence, plan: plan(), notice };
    const plans = await openPlans("Your plan");
    expect(within(plans).getByText("Active until 19 March 2027.")).toBeTruthy();
    expect(within(plans).getByText(body)).toBeTruthy();
    expect(within(plans).getByRole("button", { name: "Manage your plan" })).toBeTruthy();
  });

  it("with a Lifetime plan, keeps Plans in the sidebar and shows Your plan without an end or Manage", async () => {
    licence = { ...licence, plan: plan({ plan: "lifetime", expires: null, renews: false }) };
    const plans = await openPlans("Your plan");
    expect(within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("button").map((entry) => entry.textContent)).toEqual([
      "Transcribe",
      "History",
      "Plans",
      "Settings",
    ]);
    expect(within(plans).getByRole("heading", { name: "Lifetime" })).toBeTruthy();
    expect(within(plans).getByText("No end date.")).toBeTruthy();
    expect(within(plans).getByText(/^You paid once\. .* There is nothing to renew\.$/)).toBeTruthy();
    expect(within(plans).getAllByRole("button").map((button) => button.textContent)).toEqual(["Settings, Licence"]);
  });

  it("after a plan ended, offers every plan and the key field as without a plan", async () => {
    licence = PLAN_ENDED;
    const plans = await openPlans();
    expect(await within(plans).findByText(/Your 3 free lectures are used\./)).toBeTruthy();
    expect(within(plans).queryByText("Your plan")).toBeNull();
    expect(within(plans).getAllByRole("button", { name: /^Buy/ })).toHaveLength(3);
    expect(within(plans).getByRole("button", { name: "Enter your key" })).toBeTruthy();
  });
});

describe("Main screen", () => {
  /** Opens the main screen with the link pasted. */
  async function withLink() {
    render(<App />);
    fireEvent.change(await screen.findByLabelText("Lecture link"), { target: { value: LINK } });
    return screen.getByRole("main");
  }

  it("says how many free lectures are left beside Transcribe, and links to the plans at none", async () => {
    let main = await withLink();
    expect(await within(main).findByText("2 of 3 free lectures left")).toBeTruthy();
    expect(within(main).queryByRole("button", { name: "See plans" })).toBeNull();
    cleanup();
    licence = FREE_USED;
    main = await withLink();
    await within(main).findByText(/0 of 3 free lectures left/);
    fireEvent.click(within(main).getByRole("button", { name: "See plans" }));
    expect(screen.getByRole("heading", { name: "Choose a plan" })).toBeTruthy();
  });

  it("shows nothing about free lectures before the first one or with a plan", async () => {
    licence = { ...licence, freeLeft: 3 };
    let main = await withLink();
    await within(main).findByRole("button", { name: "Transcribe" });
    expect(within(main).queryByText(/free lectures left/)).toBeNull();
    cleanup();
    licence = { ...licence, freeLeft: 0, plan: plan() };
    main = await withLink();
    await within(main).findByRole("button", { name: "Transcribe" });
    expect(within(main).queryByText(/free lectures left/)).toBeNull();
  });

  it("shows the way to a plan instead of starting a job when the free lectures are used", async () => {
    licence = FREE_USED;
    const main = await withLink();
    await within(main).findByText(/0 of 3 free lectures left/);
    fireEvent.click(within(main).getByRole("button", { name: "Transcribe" }));
    expect(within(main).getByText("Your 3 free lectures are used")).toBeTruthy();
    expect(within(main).getByText(KEEPS_TRANSCRIPTS("pick"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: "It is allowed" })).toBeNull();
    expect((within(main).getByLabelText("Lecture link") as HTMLInputElement).value).toBe(LINK);
    fireEvent.click(within(main).getByRole("button", { name: "I have a key" }));
    expect(screen.getByRole("tab", { name: "Licence" }).getAttribute("aria-selected")).toBe("true");
  });

  it("says when the plan ended, and the panel goes when the link changes", async () => {
    licence = PLAN_ENDED;
    const main = await withLink();
    await within(main).findByText(/0 of 3 free lectures left/);
    fireEvent.click(within(main).getByRole("button", { name: "Transcribe" }));
    expect(within(main).getByText("Your plan ended on 19 March 2027")).toBeTruthy();
    expect(within(main).getByText(KEEPS_TRANSCRIPTS("renew or buy"))).toBeTruthy();
    fireEvent.click(within(main).getByRole("button", { name: "See plans" }));
    expect(screen.getByRole("heading", { name: "Choose a plan" })).toBeTruthy();
    fireEvent.click(sidebar("Transcribe"));
    fireEvent.change(screen.getByLabelText("Lecture link"), { target: { value: `${LINK}/2` } });
    expect(screen.queryByText("Your plan ended on 19 March 2027")).toBeNull();
  });

  it("says Lectern needs the Keychain, not that the free lectures are used, and asks again on Try again", async () => {
    licence = { ...licence, ...NO_KEYCHAIN };
    const main = await withLink();
    const transcribe = await within(main).findByRole("button", { name: "Transcribe" });
    expect(within(main).queryByText(/free lectures left/)).toBeNull();
    fireEvent.click(transcribe);
    expect(within(main).queryByText(/free lectures are used/)).toBeNull();
    expect(within(main).getByText("Lectern needs access to the Keychain")).toBeTruthy();
    expect(within(main).getByText(/choose Always Allow/)).toBeTruthy();
    licence = { ...licence, ...ALL_FREE_LEFT };
    press(within(main).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(main).queryByText("Lectern needs access to the Keychain")).toBeNull());
    expect(calls("licence_status")).toHaveLength(2);
    expect(document.activeElement).toBe(within(main).getByLabelText("Lecture link"));
  });

  it("gives the real reason when Rust refuses a job: the plan ended", async () => {
    licence = { ...licence, plan: plan() };
    fake.handlers.set("start_job", () => {
      licence = PLAN_ENDED;
      throw { kind: "noPlan" };
    });
    const main = await withLink();
    fireEvent.click(await within(main).findByRole("button", { name: "Transcribe" }));
    fireEvent.click(screen.getByRole("button", { name: "It is allowed" }));
    expect(await screen.findByText("Your plan ended on 19 March 2027")).toBeTruthy();
    expect(screen.queryByText(/free lectures are used/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "See plans" }));
    expect(screen.getByRole("heading", { name: "Choose a plan" })).toBeTruthy();
  });

  it("gives the real reason when Rust refuses a job: no Keychain access, and Try again runs it again", async () => {
    fake.handlers.set("start_job", () => {
      licence = { ...licence, ...NO_KEYCHAIN };
      throw { kind: "noPlan" };
    });
    const main = await withLink();
    fireEvent.click(await within(main).findByRole("button", { name: "Transcribe" }));
    fireEvent.click(screen.getByRole("button", { name: "It is allowed" }));
    expect(await screen.findByText("Lectern needs access to the Keychain")).toBeTruthy();
    await waitFor(() => expect(calls("licence_status")).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(calls("start_job")).toHaveLength(2);
    await waitFor(() => expect(calls("licence_status")).toHaveLength(3), { timeout: 200 });
  });

  it("says no plan covers the lecture when Rust refuses a job and the licence cannot be loaded again", async () => {
    fake.handlers.set("start_job", () => {
      fake.handlers.delete("licence_status");
      throw { kind: "noPlan" };
    });
    const main = await withLink();
    fireEvent.click(await within(main).findByRole("button", { name: "Transcribe" }));
    fireEvent.click(screen.getByRole("button", { name: "It is allowed" }));
    expect(await screen.findByText("No plan covers this lecture")).toBeTruthy();
  });

  it("asks the teacher question as before while a lecture may be transcribed", async () => {
    const main = await withLink();
    await within(main).findByText("2 of 3 free lectures left");
    fireEvent.click(within(main).getByRole("button", { name: "Transcribe" }));
    expect(screen.getByRole("button", { name: "It is allowed" })).toBeTruthy();
  });

  it("shows a plan that was not renewed, with Manage plan, until dismissed", async () => {
    licence = { ...licence, plan: plan(), notice: "notRenewed" };
    const main = await withLink();
    expect(await within(main).findByText("Your plan was not renewed")).toBeTruthy();
    expect(within(main).getByText(/Your Yearly plan stays active until 19 March 2027/)).toBeTruthy();
    fireEvent.click(within(main).getByRole("button", { name: "Manage plan" }));
    expect(calls("open_plan_page")).toEqual([{ page: "manage" }]);
    fireEvent.click(within(main).getByRole("button", { name: "Dismiss" }));
    expect(within(main).queryByText("Your plan was not renewed")).toBeNull();
  });

  it("says to write to support, without Manage plan, when the licence service could not renew the plan", async () => {
    licence = { ...licence, plan: plan(), notice: "needsSupport" };
    const main = await withLink();
    expect(await within(main).findByText("Your plan could not be renewed")).toBeTruthy();
    expect(within(main).getByText(/stays active until 19 March 2027\..*support@lecternstudy\.com/)).toBeTruthy();
    expect(within(main).queryByText(/cancelled, or a payment failed/)).toBeNull();
    expect(within(main).queryByRole("button", { name: "Manage plan" })).toBeNull();
  });

  it("asks to go online once when renewing could not reach the licence service", async () => {
    licence = { ...licence, plan: plan(), notice: "connectToRenew" };
    const main = await withLink();
    expect(await within(main).findByText("Connect to the internet once before 19 March 2027")).toBeTruthy();
    expect(within(main).queryByRole("button", { name: "Manage plan" })).toBeNull();
  });

  it("says how to free a Mac when the key could not be activated at start because it is on all its Macs", async () => {
    licence = { ...licence, plan: plan({ plan: "lifetime", expires: null, renews: false }), notice: "tooManyMacs" };
    const main = await withLink();
    expect(await within(main).findByText("This Mac is not counted for your key")).toBeTruthy();
    expect(within(main).getByText(/free one on Your Macs in Settings, Licence, or on the website/)).toBeTruthy();
    expect(within(main).queryByRole("button", { name: "Manage plan" })).toBeNull();
    fireEvent.click(within(main).getByRole("button", { name: "Dismiss" }));
    expect(within(main).queryByText("This Mac is not counted for your key")).toBeNull();
  });

  it("says to write to support when the key could not be activated at start because it was revoked", async () => {
    licence = { ...licence, plan: plan(), notice: "revoked" };
    const main = await withLink();
    expect(await within(main).findByText("Your key has been revoked")).toBeTruthy();
    expect(within(main).getByText(/Write to support@lecternstudy\.com/)).toBeTruthy();
  });

  it("loads the free lectures again after a job", async () => {
    let finish: (transcript: unknown) => void = () => {};
    fake.handlers.set("start_job", () => new Promise((resolve) => (finish = resolve)));
    const main = await withLink();
    await within(main).findByText("2 of 3 free lectures left");
    fireEvent.click(within(main).getByRole("button", { name: "Transcribe" }));
    fireEvent.click(screen.getByRole("button", { name: "It is allowed" }));
    act(() => fake.sendState(doneView()));
    licence = { ...licence, freeLeft: 1 };
    await act(async () =>
      finish({ title: "T", language: "en", silences: [], segments: [], fileName: "t.txt", media: null, passages: [],
        text: "", date: "2026-10-14", duration: 0, folder: "~", historyId: 1, historyError: null, warnings: [] }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Open transcript" }));
    fireEvent.click(screen.getByRole("button", { name: "Transcribe another lecture" }));
    expect(await screen.findByText("1 of 3 free lectures left")).toBeTruthy();
  });

  it("renews when the app opens", async () => {
    await withLink();
    await screen.findByText("2 of 3 free lectures left");
    expect(calls("renew_licence")).toHaveLength(1);
  });
});
