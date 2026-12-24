import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { LicenceView } from "../src/api/tauri";
import { ALL_FREE_LEFT, FREE_USED, LINK, NO_KEYCHAIN, plan, PLAN_ENDED, queued } from "./answers";
import { list } from "./fakeQueue";
import { calls, fake, invoke } from "./fakeTauri";
import { answerLicence, rust } from "./licenceFake";
import { allow, goHome, KEY_FIELD, pasteLink, press, pressTranscribe, TEACHER } from "./navigate";
import { queueView } from "./queueViews";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** The design's words under a needs-a-plan title, with `choice` (`pick`, or `renew or buy`). */
const KEEPS_TRANSCRIPTS = (choice: string) =>
  new RegExp(
    `To transcribe this lecture, ${choice} a plan\\. Everything you have already transcribed stays here\\.`,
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
    await pasteLink();
    return screen.getByRole("main");
  }

  /** Presses Transcribe; Rust refuses the lecture, and the licence is then `licence`. */
  async function refusedFor(licence: LicenceView) {
    pressTranscribe();
    await screen.findByRole("button", { name: "Stop" });
    rust.licence = licence;
    await act(async () => list.pause({ kind: "noPlan" }));
  }

  /** Presses I have a key, which opens Plans with the focus in the key field; then goes back. */
  function lookAtKeyField() {
    fireEvent.click(screen.getByRole("button", { name: "I have a key" }));
    expect(document.activeElement).toBe(screen.getByLabelText(KEY_FIELD));
    goHome();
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
    allow();
    pressTranscribe();
    expect(within(main).getByText("Your 3 free lectures are used")).toBeTruthy();
    expect(within(main).getByText(KEEPS_TRANSCRIPTS("pick"))).toBeTruthy();
    expect(within(main).getByText("mediaserver.unige.ch/play/311754")).toBeTruthy();
    expect(document.activeElement).toBe(within(main).getByRole("button", { name: "See plans" }));
    expect(calls("add_to_queue")).toEqual([]);
    lookAtKeyField();
    expect(screen.getByLabelText<HTMLInputElement>("Lecture link").value).toBe(LINK);
    expect((await screen.findByRole<HTMLInputElement>("checkbox", { name: TEACHER })).checked).toBe(true);
  });

  it("says when the plan ended, and Paste another link leads back to an empty field", async () => {
    rust.licence = PLAN_ENDED;
    const main = await withLink();
    await within(main).findByText(/0 of 3 free lectures left/);
    allow();
    pressTranscribe();
    expect(within(main).getByText("Your plan ended on 19 March 2027")).toBeTruthy();
    expect(within(main).getByText(KEEPS_TRANSCRIPTS("renew or buy"))).toBeTruthy();
    fireEvent.click(within(main).getByRole("button", { name: "Paste another link" }));
    const field = screen.getByLabelText("Lecture link") as HTMLInputElement;
    expect(field.value).toBe("");
    expect(document.activeElement).toBe(field);
    expect(screen.queryByText("Your plan ended on 19 March 2027")).toBeNull();
  });

  it("says Lectern needs the Keychain, not that the free lectures are used, and asks again on Try again", async () => {
    rust.licence = { ...rust.licence, ...NO_KEYCHAIN };
    const main = await withLink();
    await waitFor(() =>
      expect(within(main).getByRole("button", { name: "Transcribe" }).hasAttribute("disabled")).toBe(true),
    );
    expect(within(main).queryByText(/free lectures left/)).toBeNull();
    allow();
    fireEvent.submit(within(main).getByLabelText("Lecture link"));
    expect(calls("add_to_queue")).toEqual([]);
    expect(within(main).queryByText(/free lectures are used/)).toBeNull();
    expect(within(main).getByText("Lectern needs access to the Keychain")).toBeTruthy();
    expect(within(main).getByText(/choose Always Allow/)).toBeTruthy();
    rust.licence = { ...rust.licence, ...ALL_FREE_LEFT };
    press(within(main).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(main).queryByText("Lectern needs access to the Keychain")).toBeNull());
    expect(calls("licence_status")).toHaveLength(2);
    expect(document.activeElement).toBe(within(main).getByLabelText("Lecture link"));
  });

  it("opens the key field from the notice about the Keychain, and keeps the link", async () => {
    rust.licence = { ...rust.licence, ...NO_KEYCHAIN };
    await withLink();
    await screen.findByText("Lectern needs access to the Keychain");
    lookAtKeyField();
    expect(screen.getByLabelText<HTMLInputElement>("Lecture link").value).toBe(LINK);
  });

  it("lets a plan transcribe while the Keychain cannot be read, and does not ask for it", async () => {
    rust.licence = { ...NO_KEYCHAIN, mayTranscribe: true, plan: plan() };
    await withLink();
    expect(screen.queryByText("Lectern needs access to the Keychain")).toBeNull();
    allow();
    pressTranscribe();
    await waitFor(() => expect(calls("start_queue")).toHaveLength(1));
  });

  it("gives the real reason when Rust refuses a job: the plan ended", async () => {
    rust.licence = { ...rust.licence, plan: plan() };
    await withLink();
    allow();
    await refusedFor(PLAN_ENDED);
    expect(await screen.findByText("Your plan ended on 19 March 2027")).toBeTruthy();
    expect(screen.queryByText(/free lectures are used/)).toBeNull();
    lookAtKeyField();
    expect(screen.getByText("Your plan ended on 19 March 2027")).toBeTruthy();
    expect(screen.getByText("mediaserver.unige.ch/play/311754")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "See plans" }));
    expect(screen.getByRole("heading", { name: "Choose a plan" })).toBeTruthy();
  });

  it("gives the real reason when Rust refuses a job: no Keychain access, and Try again runs it again", async () => {
    await withLink();
    allow();
    await refusedFor({ ...rust.licence, ...NO_KEYCHAIN });
    expect(await screen.findByText("Lectern needs access to the Keychain")).toBeTruthy();
    await waitFor(() => expect(calls("licence_status")).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(calls("start_queue")).toHaveLength(2);
    act(() => list.pause({ kind: "noPlan" }));
    await waitFor(() => expect(calls("licence_status")).toHaveLength(3), { timeout: 200 });
  });

  it("says no plan covers the lecture when Rust refuses a job and the licence cannot be loaded again", async () => {
    await withLink();
    allow();
    fake.handlers.set("licence_status", () => Promise.reject("busy"));
    await refusedFor(FREE_USED);
    expect(await screen.findByText("No plan covers this lecture")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Go on" })).toBeTruthy();
  });

  it("offers to go on once a plan covers the lecture that waited for it", async () => {
    await withLink();
    allow();
    await refusedFor(FREE_USED);
    await screen.findByText("Your 3 free lectures are used");
    rust.licence = { ...rust.licence, mayTranscribe: true, plan: plan() };
    act(() => list.show(queueView({ waiting: [queued(1)], pausedBy: { kind: "diskFull" } })));
    await act(async () => list.show(queueView({ waiting: [queued(1)], pausedBy: { kind: "noPlan" } })));
    expect(await screen.findByRole("heading", { name: "You can go on" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Go on" }));
    expect(calls("start_queue")).toHaveLength(2);
  });

  it("shows a plan that was not renewed, with Manage your plan, until dismissed", async () => {
    rust.licence = { ...rust.licence, plan: plan(), notice: "notRenewed" };
    const main = await withLink();
    expect(await within(main).findByText("Your plan was not renewed")).toBeTruthy();
    expect(within(main).getByText(/Your Yearly plan stays active until 19 March 2027/)).toBeTruthy();
    fireEvent.click(within(main).getByRole("button", { name: "Manage your plan" }));
    expect(calls("open_plan_page")).toEqual([{ page: "manage" }]);
    fireEvent.click(within(main).getByRole("button", { name: "OK" }));
    expect(within(main).queryByText("Your plan was not renewed")).toBeNull();
  });

  it("says to write to support, without Manage plan, when the licence service could not renew the plan", async () => {
    rust.licence = { ...rust.licence, plan: plan(), notice: "needsSupport" };
    const main = await withLink();
    expect(await within(main).findByText("Your plan could not be renewed")).toBeTruthy();
    expect(within(main).getByText(/stays active until 19 March 2027\..*support@lecternstudy\.com/)).toBeTruthy();
    expect(within(main).queryByText(/cancelled, or a payment failed/)).toBeNull();
    expect(within(main).queryByRole("button", { name: "Manage your plan" })).toBeNull();
  });

  it("asks to go online once when renewing could not reach the licence service", async () => {
    rust.licence = { ...rust.licence, plan: plan(), notice: "connectToRenew" };
    const main = await withLink();
    expect(await within(main).findByText("Go online once before 19 March 2027")).toBeTruthy();
    expect(within(main).queryByRole("button", { name: "Manage your plan" })).toBeNull();
  });

  it("says how to free a Mac when the key could not be activated at start because it is on all its Macs", async () => {
    rust.licence = { ...rust.licence, plan: plan({ plan: "semester" }), notice: "tooManyMacs" };
    const main = await withLink();
    expect(await within(main).findByText("This computer is not counted for your key")).toBeTruthy();
    expect(within(main).getByText(/already active on 3 computers.*remove another under Your computers in Settings/)).toBeTruthy();
    expect(within(main).queryByRole("button", { name: "Manage your plan" })).toBeNull();
    expect(within(main).getByRole("button", { name: "Open Settings" })).toBeTruthy();
    fireEvent.click(within(main).getByRole("button", { name: "OK" }));
    expect(within(main).queryByText("This computer is not counted for your key")).toBeNull();
  });

  it("says to write to support when the key could not be activated at start because it was revoked", async () => {
    rust.licence = { ...rust.licence, plan: plan(), notice: "revoked" };
    const main = await withLink();
    expect(await within(main).findByText("Your key has been revoked")).toBeTruthy();
    expect(within(main).getByText(/Write to support@lecternstudy\.com/)).toBeTruthy();
  });

  it("loads the free lectures again after a job", async () => {
    const main = await withLink();
    await within(main).findByText("2 of 3 free lectures left");
    allow();
    pressTranscribe();
    await screen.findByRole("button", { name: "Stop" });
    rust.licence = { ...rust.licence, freeLeft: 1 };
    await act(async () => list.finish());
    fireEvent.click(screen.getByRole("button", { name: "Transcribe another" }));
    await pasteLink();
    expect(await screen.findByText("1 of 3 free lectures left")).toBeTruthy();
  });

  it("renews when the app opens", async () => {
    await withLink();
    await screen.findByText("2 of 3 free lectures left");
    expect(calls("renew_licence")).toHaveLength(1);
  });
});
