import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import {
  GENERAL,
  MODELS_BEGUN,
  MODELS_INSTALLED,
  MODELS_MISSING,
  MODELS_NEW,
  NOT_A_LINK,
  OLD_PROCESSOR,
  onOldProcessor,
  USABLE_LINK,
} from "./answers";
import { answerQueue, list } from "./fakeQueue";
import { calls, fake, invoke } from "./fakeTauri";
import { allow, pasteLink, pressTranscribe } from "./navigate";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** The title of the welcome. */
const WELCOME = "Turn a recorded lecture into text";

beforeEach(() => {
  fake.handlers.clear();
  fake.handlers.set("model_status", () => MODELS_NEW);
  fake.handlers.set("general_settings", () => GENERAL);
  fake.handlers.set("check_link", () => NOT_A_LINK);
  fake.handlers.set("install_models", () => new Promise(() => undefined));
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

describe("the first run", () => {
  it("welcomes someone new, without a header", async () => {
    render(<App />);
    expect(await screen.findByRole("heading", { name: WELCOME })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Lectern" })).toBeTruthy();
    expect(
      screen.getByText("Read it, search it, copy it. No account, and your lectures stay on your computer."),
    ).toBeTruthy();
    expect(screen.queryByRole("banner")).toBeNull();
    expect(calls("install_models")).toEqual([]);
  });

  it("goes from Continue to the download and from there to the home page, looking at no browser before", async () => {
    let finish: (status: unknown) => void = () => undefined;
    fake.handlers.set("install_models", () => new Promise((resolve) => (finish = resolve)));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    expect(screen.getByRole("heading", { name: "Getting Lectern ready" })).toBeTruthy();
    expect(screen.getByText("0 kB of 1.6 GB")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("main"));
    expect(calls("install_models")).toHaveLength(1);
    for (const command of ["browser_login", "site_logins"]) expect(calls(command)).toEqual([]);
    await act(async () => finish(MODELS_INSTALLED));
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
  });

  it("does not come back after the first lecture while Rust checks the models again", async () => {
    fake.handlers.set("install_models", () => Promise.resolve(MODELS_INSTALLED));
    fake.handlers.set("check_link", () => USABLE_LINK);
    answerQueue();
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await pasteLink();
    allow();
    pressTranscribe();
    await screen.findByRole("button", { name: "Stop" });
    act(() => list.skip({ kind: "protectedStream" }));
    const back = await screen.findByRole("button", { name: "Paste another link" });
    fake.handlers.set("model_status", () => new Promise(() => undefined));
    fireEvent.click(back);
    expect(screen.queryByRole("heading", { name: WELCOME })).toBeNull();
    expect(screen.getByLabelText("Lecture link")).toBeTruthy();
  });

  it("is not shown to someone who used Lectern before, nor once the model is there", async () => {
    fake.handlers.set("model_status", () => MODELS_BEGUN);
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Getting Lectern ready" })).toBeTruthy();
    cleanup();
    fake.handlers.set("model_status", () => ({ ...MODELS_INSTALLED, welcome: true }));
    render(<App />);
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: WELCOME })).toBeNull();
  });

  it("waits for no browser, and shows the home page when Rust cannot say which there are", async () => {
    fake.handlers.set("browser_login", () => new Promise(() => undefined));
    render(<App />);
    expect(await screen.findByRole("heading", { name: WELCOME })).toBeTruthy();
    cleanup();
    fake.handlers.set("model_status", () => MODELS_INSTALLED);
    fake.handlers.set("browser_login", () => Promise.reject(new Error("disk")));
    render(<App />);
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
  });
});

describe("a computer that cannot transcribe", () => {
  /** Checks that the window says so at once, and offers nothing. */
  async function expectRefused() {
    const alert = await screen.findByRole("alert");
    expect(screen.getByRole("heading", { name: OLD_PROCESSOR.title })).toBeTruthy();
    expect(alert.textContent).toBe(OLD_PROCESSOR.title + OLD_PROCESSOR.body);
    expect(screen.queryAllByRole("button")).toEqual([]);
  }

  it.each([
    ["someone new", MODELS_NEW],
    ["someone whose download was interrupted", MODELS_BEGUN],
    ["someone whose model is gone", MODELS_MISSING],
  ])("says so to %s and starts no download", async (_, status) => {
    fake.handlers.set("model_status", () => onOldProcessor(status));
    render(<App />);
    await expectRefused();
    expect(calls("install_models")).toEqual([]);
  });

  it("offers no other try when Rust refuses the download itself", async () => {
    render(<App />);
    const go = await screen.findByRole("button", { name: "Continue" });
    fake.handlers.set("model_status", () => Promise.reject(new Error("disk")));
    fake.handlers.set("install_models", () => Promise.reject({ kind: "processorTooOld" }));
    fireEvent.click(go);
    await expectRefused();
  });

  it("still opens the home page when the model is there", async () => {
    fake.handlers.set("model_status", () => onOldProcessor(MODELS_INSTALLED));
    render(<App />);
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
  });
});
