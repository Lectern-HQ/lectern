import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { setPlatform } from "../src/job/platform";
import { PrivacyScreen } from "../src/screens/PrivacyScreen";

afterEach(() => {
  cleanup();
  setPlatform("macos");
});

/** The lines of the list titled `title`. */
function linesUnder(title: string) {
  return within(screen.getByRole("region", { name: title })).getAllByRole("listitem").map((line) => line.textContent);
}

/** What the app does, checked against the Rust side; a line changes only with that. */
describe("Privacy", () => {
  it("says what is looked at, kept and sent", () => {
    render(<PrivacyScreen />);
    expect(linesUnder("When you paste a link")).toEqual([
      "Lectern checks if you are logged in to that site inside Lectern. If you turned on a browser's login, it also looks for which browsers on this computer have a login for that site, without reading the login itself.",
    ]);
    expect(linesUnder("Your logins")).toEqual([
      "A login you make inside Lectern. You log in on the site's own login page, and Lectern keeps the login, and the login page's own, on this computer until you sign out.",
      "Only if you turn on a browser's login in Settings: your login for that site, read when you transcribe. It goes only to that site, and Lectern's copy is deleted right after the download.",
      "Lectern does not keep your passwords. One you type in the login window goes to the site's login page, and Lectern never sees the ones in your browser.",
    ]);
    expect(linesUnder("Stays on your computer")).toEqual([
      "Your recordings, audio and transcripts.",
      "The folders your transcripts were saved in, to list them for you.",
      "The name of the last lecture site, and the links waiting in your list, until each one is done, skipped or removed.",
      "How many free lectures you used and the latest date Lectern saw, kept in your Keychain.",
      "Your licence key, which holds your email. It is sent only as described below.",
      "The licence id and dates of your newest key, even after you remove it, kept in your Keychain.",
    ]);
    expect(linesUnder("Sent to our licence service, once you have a key")).toEqual([
      "Your licence id and a random id for this computer, when a key is added, replaced or removed, or each time Lectern opens until the key is counted. The random id is kept in your Keychain.",
      "Your licence id alone, to renew your plan.",
      "Your key, which holds your email, when you show your computers or remove another one, with the random id of the one you remove. The service does not keep your key.",
    ]);
    expect(screen.getByText("The service keeps the licence id, the random ids and the dates, to count your computers.")).toBeTruthy();
    expect(linesUnder("When you write to us")).toEqual([
      "Lectern opens an email in your own mail app, with its version and your system in the subject. Nothing is sent until you send it.",
    ]);
    expect(linesUnder("Downloads")).toEqual([
      "The speech model is downloaded once from huggingface.co. Nothing about your lectures is sent.",
      "Lectern looks for updates at lecternstudy.com when it opens and when you ask. This sends nothing that identifies you.",
    ]);
  });

  it("names Windows Credential Manager on Windows, never the Keychain", () => {
    setPlatform("windows");
    render(<PrivacyScreen />);
    expect(screen.queryByText(/Keychain/)).toBeNull();
    expect(screen.getAllByText(/kept in Windows Credential Manager\.$/)).toHaveLength(3);
  });
});
