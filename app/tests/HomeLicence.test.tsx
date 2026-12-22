import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import { ALL_FREE_LEFT, FREE_USED, LINK, NO_KEYCHAIN, plan, PLAN_ENDED } from "./answers";
import { calls, fake, invoke } from "./fakeTauri";
import { doneView } from "./jobViews";
import { answerLicence, rust } from "./licenceFake";
import { goHome, press } from "./navigate";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** The design's words under a needs-a-plan title, with `choice` (`pick`, or `renew or buy`). */
const KEEPS_TRANSCRIPTS = (choice: string) =>
  new RegExp(
    `To transcribe this lecture, ${choice} a plan\\. Everything you have already transcribed stays here, and you can open it any time\\.`,
  );

beforeEach(answerLicence);

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

describe("the home page and the licence", () => {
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
    rust.licence = FREE_USED;
    main = await withLink();
    await within(main).findByText(/0 of 3 free lectures left/);
    fireEvent.click(within(main).getByRole("button", { name: "See plans" }));
    expect(screen.getByRole("heading", { name: "Choose a plan" })).toBeTruthy();
  });

  it("shows nothing about free lectures before the first one or with a plan", async () => {
    rust.licence = { ...rust.licence, freeLeft: 3 };
    let main = await withLink();
    await within(main).findByRole("button", { name: "Transcribe" });
    expect(within(main).queryByText(/free lectures left/)).toBeNull();
    cleanup();
    rust.licence = { ...rust.licence, freeLeft: 0, plan: plan() };
    main = await withLink();
    await within(main).findByRole("button", { name: "Transcribe" });
    expect(within(main).queryByText(/free lectures left/)).toBeNull();
  });

  it("shows the way to a plan instead of starting a job when the free lectures are used", async () => {
    rust.licence = FREE_USED;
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
    rust.licence = PLAN_ENDED;
    const main = await withLink();
    await within(main).findByText(/0 of 3 free lectures left/);
    fireEvent.click(within(main).getByRole("button", { name: "Transcribe" }));
    expect(within(main).getByText("Your plan ended on 19 March 2027")).toBeTruthy();
    expect(within(main).getByText(KEEPS_TRANSCRIPTS("renew or buy"))).toBeTruthy();
    fireEvent.click(within(main).getByRole("button", { name: "See plans" }));
    expect(screen.getByRole("heading", { name: "Choose a plan" })).toBeTruthy();
    goHome();
    fireEvent.change(screen.getByLabelText("Lecture link"), { target: { value: `${LINK}/2` } });
    expect(screen.queryByText("Your plan ended on 19 March 2027")).toBeNull();
  });

  it("says Lectern needs the Keychain, not that the free lectures are used, and asks again on Try again", async () => {
    rust.licence = { ...rust.licence, ...NO_KEYCHAIN };
    const main = await withLink();
    const transcribe = await within(main).findByRole("button", { name: "Transcribe" });
    expect(within(main).queryByText(/free lectures left/)).toBeNull();
    fireEvent.click(transcribe);
    expect(within(main).queryByText(/free lectures are used/)).toBeNull();
    expect(within(main).getByText("Lectern needs access to the Keychain")).toBeTruthy();
    expect(within(main).getByText(/choose Always Allow/)).toBeTruthy();
    rust.licence = { ...rust.licence, ...ALL_FREE_LEFT };
    press(within(main).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(main).queryByText("Lectern needs access to the Keychain")).toBeNull());
    expect(calls("licence_status")).toHaveLength(2);
    expect(document.activeElement).toBe(within(main).getByLabelText("Lecture link"));
  });

  it("gives the real reason when Rust refuses a job: the plan ended", async () => {
    rust.licence = { ...rust.licence, plan: plan() };
    fake.handlers.set("start_job", () => {
      rust.licence = PLAN_ENDED;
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
      rust.licence = { ...rust.licence, ...NO_KEYCHAIN };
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
    rust.licence = { ...rust.licence, plan: plan(), notice: "notRenewed" };
    const main = await withLink();
    expect(await within(main).findByText("Your plan was not renewed")).toBeTruthy();
    expect(within(main).getByText(/Your Yearly plan stays active until 19 March 2027/)).toBeTruthy();
    fireEvent.click(within(main).getByRole("button", { name: "Manage plan" }));
    expect(calls("open_plan_page")).toEqual([{ page: "manage" }]);
    fireEvent.click(within(main).getByRole("button", { name: "Dismiss" }));
    expect(within(main).queryByText("Your plan was not renewed")).toBeNull();
  });

  it("says to write to support, without Manage plan, when the licence service could not renew the plan", async () => {
    rust.licence = { ...rust.licence, plan: plan(), notice: "needsSupport" };
    const main = await withLink();
    expect(await within(main).findByText("Your plan could not be renewed")).toBeTruthy();
    expect(within(main).getByText(/stays active until 19 March 2027\..*support@lecternstudy\.com/)).toBeTruthy();
    expect(within(main).queryByText(/cancelled, or a payment failed/)).toBeNull();
    expect(within(main).queryByRole("button", { name: "Manage plan" })).toBeNull();
  });

  it("asks to go online once when renewing could not reach the licence service", async () => {
    rust.licence = { ...rust.licence, plan: plan(), notice: "connectToRenew" };
    const main = await withLink();
    expect(await within(main).findByText("Connect to the internet once before 19 March 2027")).toBeTruthy();
    expect(within(main).queryByRole("button", { name: "Manage plan" })).toBeNull();
  });

  it("says how to free a Mac when the key could not be activated at start because it is on all its Macs", async () => {
    rust.licence = { ...rust.licence, plan: plan({ plan: "semester" }), notice: "tooManyMacs" };
    const main = await withLink();
    expect(await within(main).findByText("This computer is not counted for your key")).toBeTruthy();
    expect(within(main).getByText(/free one on Your computers in Settings, Licence, or on the website/)).toBeTruthy();
    expect(within(main).queryByRole("button", { name: "Manage plan" })).toBeNull();
    fireEvent.click(within(main).getByRole("button", { name: "Dismiss" }));
    expect(within(main).queryByText("This computer is not counted for your key")).toBeNull();
  });

  it("says to write to support when the key could not be activated at start because it was revoked", async () => {
    rust.licence = { ...rust.licence, plan: plan(), notice: "revoked" };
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
    rust.licence = { ...rust.licence, freeLeft: 1 };
    await act(async () =>
      finish({ title: "T", language: "en", silences: [], segments: [], fileName: "t.txt", media: null, passages: [],
        text: "", date: "2026-10-14", duration: 0, folder: "~", historyId: 1, historyError: null, warnings: [] }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Open transcript" }));
    goHome();
    expect(await screen.findByText("1 of 3 free lectures left")).toBeTruthy();
  });

  it("renews when the app opens", async () => {
    await withLink();
    await screen.findByText("2 of 3 free lectures left");
    expect(calls("renew_licence")).toHaveLength(1);
  });
});
