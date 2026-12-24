import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../src/App";
import type { LinkCheck, LoginCase } from "../src/api/tauri";
import { ASKS_FOR_KEY, LINK, linkWith, BROWSER_LOGIN_OFF, NOT_A_LINK, WILL_LOG_IN } from "./answers";
import { list } from "./fakeQueue";
import { calls, fake, invoke } from "./fakeTauri";
import { answerLicence, rust } from "./licenceFake";
import { allow, goHome, openSettings, pasteLink, pressTranscribe, TEACHER } from "./navigate";

vi.mock("@tauri-apps/api/core", async () => {
  const tauri = await import("./fakeTauri");
  return { invoke: tauri.invoke, Channel: tauri.FakeChannel };
});

/** What a missing tick says. */
const TICK_FIRST = "Lectern can only start if your teacher allows it. Tick the box to confirm.";

beforeEach(() => {
  answerLicence();
  fake.handlers.set("browser_login", () => BROWSER_LOGIN_OFF);
  fake.handlers.set("use_browser_login", (args) => ({ ...BROWSER_LOGIN_OFF, on: args.on }));
});

afterEach(() => {
  cleanup();
  invoke.mockClear();
});

/** Opens the app, pastes the link that Rust checks as `check`, ticks the box and presses Transcribe. */
async function transcribe(check: LinkCheck) {
  fake.handlers.set("check_link", () => check);
  render(<App />);
  await pasteLink();
  allow();
  pressTranscribe();
}

/** The names of the commands called, of those in `names`, in order. */
const order = (...names: string[]) => invoke.mock.calls.map(([name]) => name).filter((name) => names.includes(name));

describe("the link", () => {
  it("shows only the field until there is a link, then what the job needs", async () => {
    render(<App />);
    const field = await screen.findByLabelText("Lecture link");
    expect(document.activeElement).toBe(field);
    expect(screen.queryByRole("button", { name: "Transcribe" })).toBeNull();
    fireEvent.change(field, { target: { value: LINK } });
    expect(screen.getByText("Checking the link…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Transcribe" })).toBeNull();
    expect(await screen.findByRole("button", { name: "Transcribe" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear the link" }));
    expect((field as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("button", { name: "Transcribe" })).toBeNull();
  });

  it("starts nothing with Enter while it is checked or when it is wrong", async () => {
    fake.handlers.set("check_link", () => NOT_A_LINK);
    render(<App />);
    const field = await screen.findByLabelText("Lecture link");
    fireEvent.change(field, { target: { value: "lecture seven" } });
    fireEvent.submit(field);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "This is not a link. Paste the address from the top bar of your browser.",
    );
    fireEvent.submit(field);
    expect(calls("add_to_queue")).toEqual([]);
  });

  it("gives Rust's reason for a link it refuses", async () => {
    fake.handlers.set("check_link", () => ({ kind: "unusable", problem: { kind: "refused", reason: "only https links are accepted" } }));
    render(<App />);
    fireEvent.change(await screen.findByLabelText("Lecture link"), { target: { value: "http://a.ch" } });
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Only https links are accepted. Paste the address from the top bar of your browser.",
    );
  });

  it("can still be tried when Rust could not check it", async () => {
    fake.handlers.set("check_link", () => Promise.reject("failed"));
    render(<App />);
    await pasteLink();
    expect(screen.getByText("Lectern could not check this link. You can still try it.")).toBeTruthy();
    allow();
    pressTranscribe();
    expect(calls("add_to_queue")).toHaveLength(1);
  });

  const CASES: [LoginCase, string][] = [
    [{ kind: "willLogIn" }, "Link looks fine. You will log in to your lecture site inside Lectern."],
    [{ kind: "signedIn" }, "Link looks fine. You are signed in to mediaserver.unige.ch inside Lectern. Sign out"],
    [{ kind: "browserFound", browser: "Dia", asksForKey: true }, "Link looks fine. Lectern will use your login in Dia."],
    [{ kind: "browserNotFound", browser: "Dia" }, "Link looks fine. Dia has no login for mediaserver.unige.ch yet."],
    [{ kind: "browserNotChecked", browser: "Dia", needsAccess: false }, "Link looks fine. Lectern will look for your login in Dia."],
    [{ kind: "browserNotChecked", browser: "Safari", needsAccess: true }, "Link looks fine. Lectern needs Full Disk Access to read your login in Safari."],
  ];
  it.each(CASES)("says which login the job will use: %j", async (login, words) => {
    fake.handlers.set("check_link", () => linkWith(login));
    render(<App />);
    await pasteLink();
    expect(screen.getByText(/^Link looks fine\./).textContent).toBe(words);
  });

  it("signs out of the login made inside, then checks the link again", async () => {
    let signedIn = true;
    fake.handlers.set("check_link", () => (signedIn ? linkWith({ kind: "signedIn" }) : WILL_LOG_IN));
    fake.handlers.set("sign_out_inside", () => void (signedIn = false));
    render(<App />);
    await pasteLink();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByText(/You will log in to your lecture site inside Lectern/)).toBeTruthy();
  });

  it("is kept with its tick while Settings shows, and forgotten once a job has it", async () => {
    render(<App />);
    await pasteLink();
    allow();
    await openSettings();
    goHome();
    await pasteLink();
    expect((screen.getByLabelText("Lecture link") as HTMLInputElement).value).toBe(LINK);
    expect((screen.getByRole("checkbox", { name: TEACHER }) as HTMLInputElement).checked).toBe(true);
    pressTranscribe();
    await screen.findByRole("button", { name: "Stop" });
    act(() => list.skip({ kind: "protectedStream" }));
    fireEvent.click(await screen.findByRole("button", { name: "Paste another link" }));
    expect(((await screen.findByLabelText("Lecture link")) as HTMLInputElement).value).toBe("");
  });
});

describe("the teacher's permission", () => {
  it("is asked for before anything starts, and a tick clears what was missing", async () => {
    render(<App />);
    await pasteLink();
    expect(screen.queryByText(TICK_FIRST)).toBeNull();
    pressTranscribe();
    expect(screen.getByText(TICK_FIRST)).toBeTruthy();
    expect(calls("add_to_queue")).toEqual([]);
    allow();
    expect(screen.queryByText(TICK_FIRST)).toBeNull();
    pressTranscribe();
    expect(calls("add_to_queue")).toEqual([expect.objectContaining({ link: LINK })]);
  });

  it("is given for one link only", async () => {
    render(<App />);
    await pasteLink();
    allow();
    await pasteLink(`${LINK}/2`);
    expect((screen.getByRole("checkbox", { name: TEACHER }) as HTMLInputElement).checked).toBe(false);
    pressTranscribe();
    expect(calls("add_to_queue")).toEqual([]);
  });
});

describe("the first login inside the app", () => {
  it("opens the login window, and starts the job once the user logged in", async () => {
    let loggedIn = false;
    fake.handlers.set("log_in_inside", () => loggedIn);
    await transcribe(WILL_LOG_IN);
    expect(screen.getByRole("heading", { name: "Log in to your lecture site" })).toBeTruthy();
    expect(calls("log_in_inside")).toEqual([]);
    const logIn = screen.getByRole("button", { name: "Log in" });
    expect(document.activeElement).toBe(logIn);
    await act(async () => fireEvent.click(logIn));
    expect(calls("log_in_inside")).toEqual([{ link: LINK }]);
    expect(calls("add_to_queue")).toEqual([]);
    loggedIn = true;
    await act(async () => fireEvent.click(logIn));
    expect(calls("add_to_queue")).toHaveLength(1);
  });

  it("says why the window could not open, and stays", async () => {
    fake.handlers.set("log_in_inside", () => Promise.reject("the app's window is closed"));
    await transcribe(WILL_LOG_IN);
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The app's window is closed.");
    expect(screen.getByRole("button", { name: "Log in" })).toBeTruthy();
  });

  it.each(["Paste another link", "The window does not work? Use a browser's login"])(
    "starts nothing when the login comes after the user left with %s",
    async (way) => {
      let answer: (loggedIn: boolean) => void = () => undefined;
      fake.handlers.set("log_in_inside", () => new Promise<boolean>((resolve) => (answer = resolve)));
      await transcribe(WILL_LOG_IN);
      fireEvent.click(screen.getByRole("button", { name: "Log in" }));
      fireEvent.click(screen.getByRole("button", { name: way }));
      await act(async () => answer(true));
      expect(calls("add_to_queue")).toEqual([]);
    },
  );

  it("leads to the browser's login in Settings when the window does not work", async () => {
    await transcribe(WILL_LOG_IN);
    fireEvent.click(screen.getByRole("button", { name: "The window does not work? Use a browser's login" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Logins" }));
  });
});

describe("before macOS asks for a browser's key", () => {
  it("says what it will ask, and Continue starts the job", async () => {
    await transcribe(ASKS_FOR_KEY);
    expect(screen.getByRole("heading", { name: "Your Mac will ask for permission" })).toBeTruthy();
    expect(screen.getByText(/may use the key Google Chrome keeps for your logins/)).toBeTruthy();
    expect(calls("add_to_queue")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(calls("add_to_queue")).toHaveLength(1);
    expect(calls("use_browser_login")).toEqual([]);
  });

  it("turns the browser's login off before it opens the login window", async () => {
    fake.handlers.set("log_in_inside", () => true);
    await transcribe(ASKS_FOR_KEY);
    fake.handlers.set("check_link", () => WILL_LOG_IN);
    fireEvent.click(screen.getByRole("button", { name: "Log in here" }));
    await waitFor(() => expect(calls("add_to_queue")).toHaveLength(1));
    expect(calls("use_browser_login")).toEqual([{ on: false }]);
    expect(order("use_browser_login", "log_in_inside", "add_to_queue")).toEqual(["use_browser_login", "log_in_inside", "add_to_queue"]);
  });

  it("stays on the login when the window was closed without one", async () => {
    fake.handlers.set("log_in_inside", () => false);
    await transcribe(ASKS_FOR_KEY);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Log in here" })));
    expect(await screen.findByRole("heading", { name: "Log in to your lecture site" })).toBeTruthy();
    expect(calls("add_to_queue")).toEqual([]);
  });

  it("opens no window when the choice could not be saved, and says why", async () => {
    fake.handlers.set("use_browser_login", () => Promise.reject("the settings could not be saved"));
    await transcribe(ASKS_FOR_KEY);
    fireEvent.click(screen.getByRole("button", { name: "Log in here" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The settings could not be saved.");
    expect(calls("log_in_inside")).toEqual([]);
  });
});

describe("the notice that logging in is simpler", () => {
  const TITLE = "Logging in is simpler now";
  beforeEach(() => void fake.handlers.set("browser_login", () => ({ ...BROWSER_LOGIN_OFF, noticeDue: true })));

  it("goes with OK, which reads no browser, and the link is checked again", async () => {
    render(<App />);
    const notice = (await screen.findByText(TITLE)).closest<HTMLElement>("[role=status]")!;
    await pasteLink();
    fireEvent.click(within(notice).getByRole("button", { name: "OK" }));
    await waitFor(() => expect(screen.queryByText(TITLE)).toBeNull());
    expect(calls("use_browser_login")).toEqual([{ on: false }]);
    await waitFor(() => expect(calls("check_link")).toHaveLength(2));
  });

  it("keeps the browser's login if the user wants, and shows where it is chosen", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Keep using my browser" }));
    const logins = await screen.findByRole("heading", { name: "Logins" });
    expect(document.activeElement).toBe(logins);
    expect(calls("use_browser_login")).toEqual([{ on: true }]);
  });

  it("stays and says why when the answer could not be saved", async () => {
    fake.handlers.set("use_browser_login", () => Promise.reject("the settings could not be saved"));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "OK" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The settings could not be saved.");
    expect(screen.getByText(TITLE)).toBeTruthy();
  });

  it("does not show while it is not due or not known", async () => {
    for (const answer of [() => BROWSER_LOGIN_OFF, () => Promise.reject("bad")]) {
      fake.handlers.set("browser_login", answer);
      const { unmount } = render(<App />);
      await screen.findByLabelText("Lecture link");
      await act(async () => undefined);
      expect(screen.queryByText(TITLE)).toBeNull();
      unmount();
    }
  });

  it("waits behind the Keychain, which blocks lectures, and comes before a licence notice", async () => {
    rust.licence = { ...rust.licence, keychainUnreadable: true, mayTranscribe: false, notice: "revoked" };
    render(<App />);
    expect(await screen.findByText("Lectern needs access to the Keychain")).toBeTruthy();
    expect(screen.queryByText(TITLE)).toBeNull();
    rust.licence = { ...rust.licence, keychainUnreadable: false, mayTranscribe: true };
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(TITLE)).toBeTruthy();
    expect(screen.queryByText("Your key has been revoked")).toBeNull();
  });
});
