import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import { GENERAL, LINK, MODELS_BEGUN, MODELS_INSTALLED, MODELS_NEW, NOT_A_LINK, USABLE_LINK } from "./answers";
import { calls, fake, invoke } from "./fakeTauri";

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
    for (const command of ["browsers", "browser_login", "site_logins"]) expect(calls(command)).toEqual([]);
    await act(async () => finish(MODELS_INSTALLED));
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
  });

  it("does not come back after the first lecture while Rust checks the models again", async () => {
    fake.handlers.set("install_models", () => Promise.resolve(MODELS_INSTALLED));
    fake.handlers.set("check_link", () => USABLE_LINK);
    fake.handlers.set("start_job", () => Promise.reject({ kind: "protectedStream" }));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    fireEvent.change(await screen.findByLabelText("Lecture link"), { target: { value: LINK } });
    fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Transcribe" }));
    fireEvent.click(screen.getByRole("button", { name: "It is allowed" }));
    const back = await screen.findByRole("button", { name: "Back to start" });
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
    fake.handlers.set("browsers", () => new Promise(() => undefined));
    render(<App />);
    expect(await screen.findByRole("heading", { name: WELCOME })).toBeTruthy();
    cleanup();
    fake.handlers.set("model_status", () => MODELS_INSTALLED);
    fake.handlers.set("browsers", () => Promise.reject(new Error("disk")));
    render(<App />);
    expect(await screen.findByLabelText("Lecture link")).toBeTruthy();
  });
});
