import { describe, expect, it } from "vitest";

import shared from "../shared/failures.json";
import { failureMessage, toFailure, withFailureReason, type JobFailure } from "../src/job/failures";
import type { Step } from "../src/job/model";

describe("failures from the Rust side", () => {
  it("are kept when they have a known kind", () => {
    const failure = { kind: "diskFull" };
    expect(toFailure(failure)).toBe(failure);
  });

  it("become `other` when they are a plain message, an error or unknown", () => {
    expect(toFailure("a job is already running")).toEqual({ kind: "other", detail: "a job is already running" });
    expect(toFailure(new Error("boom"))).toEqual({ kind: "other", detail: "boom" });
    expect(toFailure({ kind: "noSuchKind" })).toEqual({ kind: "other", detail: "" });
    expect(toFailure(null)).toEqual({ kind: "other", detail: "" });
  });
});

describe("failure messages", () => {
  it("exist for every kind in the shared list, as full sentences", () => {
    for (const { kind } of shared) {
      const message = failureMessage({
        kind,
        detail: "x",
        tool: "ffmpeg",
        browser: "Dia",
        host: "a.ch",
        unreadable: [],
        needsAccess: [],
        maxBytes: 12e9,
        maxHours: 6,
      } as JobFailure);
      expect(message.title, kind).not.toBe("");
      expect(message.body, kind).toMatch(/^[A-Z].*[.!?]$/);
      expect(message.body, kind).not.toMatch(/[{}[\]]/);
    }
  });

  it("name the site and the browser to log in with, and the browsers not checked", () => {
    const message = failureMessage({
      kind: "notLoggedIn",
      host: "mediaserver.unige.ch",
      browser: "Arc",
      unreadable: ["Brave"],
      needsAccess: ["Google Chrome", "Firefox"],
    });
    expect(message).toEqual({
      title: "Log in to your lecture site",
      body:
        "Lectern found no login for mediaserver.unige.ch in Arc. Log in here, or log in to the site in Arc, then try again. " +
        "Lectern could check Google Chrome, Firefox only with Full Disk Access, which lets an app read all " +
        "your files, Mail and Messages included. " +
        "Lectern could not check Brave.",
      retry: true,
      error: false,
      step: "Not logged in to the site",
      buttons: [
        { action: "logIn", label: "Log in here" },
        { action: "tryAgain", label: "Try again" },
        { action: "useAnotherBrowser", label: "Use another browser" },
      ],
      actions: ["logInInside", "chooseBrowser"],
    });
  });

  it("use default words for an empty field and leave out a part whose field is empty", () => {
    const { body } = failureMessage({
      kind: "notLoggedIn",
      host: "a.ch",
      browser: null,
      unreadable: [],
      needsAccess: [],
    });
    expect(body).toBe(
      "Lectern found no login for a.ch in your browser. Log in here, or log in to the site in your browser, then try again.",
    );
  });

  it("name the browser, in the title too, when its login cannot be read", () => {
    expect(failureMessage({ kind: "browserOpen", browser: "Microsoft Edge" })).toEqual({
      title: "Close Microsoft Edge first",
      body: "Microsoft Edge is open and keeps its login locked. Close every Microsoft Edge window, then try again. Or log in here, inside Lectern.",
      retry: true,
      error: false,
      step: "Browser is open",
      buttons: [
        { action: "logIn", label: "Log in here" },
        { action: "tryAgain", label: "Microsoft Edge is closed, try again" },
      ],
      actions: ["logInInside"],
    });
    const access = failureMessage({ kind: "needsAccess", browser: "Google Chrome" });
    expect(access.title).toBe("Lectern cannot read Google Chrome");
    expect(access.body).toMatch(/^Your Mac protects the login in Google Chrome\. The simplest way is to log in/);
    expect(access.body).toContain("all your files, Mail and Messages included");
    expect(access.retry).toBe(false);
    expect(access.buttons.map(({ action }) => action)).toEqual(["logIn", "openSystemSettings", "useAnotherBrowser"]);
    expect(failureMessage({ kind: "appBound", browser: "Google Chrome" }).title).toBe(
      "Google Chrome keeps its login to itself",
    );
    expect(failureMessage({ kind: "appBound", browser: "Google Chrome" }).actions).toEqual(["logInInside", "chooseBrowser"]);
    expect(failureMessage({ kind: "keychainDenied", browser: "Dia" }).body).toContain("Try again and choose Allow");
    const inside = failureMessage({ kind: "notLoggedInInside", browser: "Dia" });
    expect(inside.title).toBe("Log in to your lecture site");
    expect(inside.body).toMatch(/^Lectern could not read the login in Dia\. Lectern opens the site in a window of its own/);
    expect(inside.actions).toEqual(["logInInside"]);
    expect(failureMessage({ kind: "notLoggedInInside", browser: null }).body).toBe(
      "Lectern opens the site in a window of its own. You log in once, and Lectern keeps the login on this computer until you sign out.",
    );
    const expired = failureMessage({ kind: "insideLoginExpired" });
    expect(expired.title).toBe("Your login has expired");
    expect(expired.body).toBe("Log in to the site again, and Lectern goes on by itself.");
    expect(expired.actions).toEqual(["logInInside"]);
  });

  it("offer to log in inside the app for every login that cannot be read, and never a cookies.txt", () => {
    const browserFailures: JobFailure[] = [
      { kind: "notLoggedIn", host: "a.ch", browser: "Safari", unreadable: [], needsAccess: [] },
      { kind: "needsAccess", browser: "Safari" },
      { kind: "browserOpen", browser: "Firefox" },
      { kind: "appBound", browser: "Google Chrome" },
      { kind: "keychainDenied", browser: "Dia" },
      { kind: "notLoggedInInside", browser: null },
      { kind: "sessionExpired", browser: "Dia" },
      { kind: "insideLoginExpired" },
    ];
    for (const failure of browserFailures) {
      const message = failureMessage(failure);
      expect(message.actions, failure.kind).toContain("logInInside");
      expect(message.buttons[0].action, failure.kind).toBe("logIn");
      expect(`${message.title} ${message.body}`, failure.kind).not.toMatch(/cookies\.txt/);
    }
  });

  it("put where the failed step stopped and why in its line, as the design writes it", () => {
    const steps: Step[] = [
      { id: "login", state: "done", detail: "Dia, a.ch" },
      { id: "download", state: "failed", progress: 0.08, detail: "120 MB of 1.5 GB" },
    ];
    expect(withFailureReason(steps, undefined)).toBe(steps);
    const full = withFailureReason(steps, { kind: "diskFull" });
    expect(full.map((s) => s.detail)).toEqual(["Dia, a.ch", "Stopped at 8%, not enough disk space"]);
    expect(withFailureReason(steps, { kind: "other", detail: "boom" })[1].detail).toBe("Stopped at 8%");
    const login: Step[] = [{ id: "login", state: "failed", detail: "Dia, a.ch" }];
    const expired = withFailureReason(login, { kind: "sessionExpired", browser: "Dia" });
    expect(expired[0].detail).toBe("Login expired");
    expect(withFailureReason(login, { kind: "other", detail: "" })[0].detail).toBe("Dia, a.ch");
  });

  it("say to log in again here, or in the browser whose login expired", () => {
    const message = failureMessage({ kind: "sessionExpired", browser: "Dia" });
    expect(message.body).toMatch(
      /^Log in to the site again here, and Lectern goes on by itself\. Or log in to it in Dia, then try again: Dia can take up to half a minute/,
    );
    expect(message.retry).toBe(true);
  });

  it("offer Retry only where trying again can help", () => {
    expect(failureMessage({ kind: "unsupportedSite" }).retry).toBe(false);
    expect(failureMessage({ kind: "protectedStream" }).retry).toBe(false);
    expect(failureMessage({ kind: "toolMissing", tool: "ffmpeg" }).body).toContain("(ffmpeg)");
    expect(failureMessage({ kind: "diskFull" }).retry).toBe(true);
  });

  it("mark as errors only what the user cannot fix inside the app", () => {
    expect(failureMessage({ kind: "protectedStream" }).error).toBe(true);
    expect(failureMessage({ kind: "unsupportedSite" }).error).toBe(true);
    expect(failureMessage({ kind: "toolMissing", tool: "ffmpeg" }).error).toBe(true);
    expect(failureMessage({ kind: "modelMissing" }).error).toBe(false);
    expect(failureMessage({ kind: "diskFull" }).error).toBe(false);
  });

  it("say plainly that a processor too old for the speech model cannot be helped by Retry", () => {
    expect(failureMessage({ kind: "processorTooOld" })).toEqual({
      title: "This computer cannot transcribe",
      body: "Its processor is too old to run the speech model. You can still read the transcripts you have.",
      retry: false,
      error: true,
      step: "Processor too old",
      buttons: [{ action: "backToLectures", label: "Back to your lectures" }],
      actions: [],
    });
  });

  it("name the limit a recording is over, and offer no Retry", () => {
    const long = failureMessage({ kind: "tooLong", maxHours: 6 });
    expect(long.title).toBe("This recording is too long");
    expect(long.body).toBe("Lectern transcribes recordings of up to 6 hours, and this one says it lasts longer.");
    const big = failureMessage({ kind: "tooBig", maxBytes: 12e9 });
    expect(big.body).toBe("Lectern downloads recordings of up to 12 GB, and this one is larger.");
    const stream = failureMessage({ kind: "unsupportedStream" });
    expect(stream.body).toBe("The site sends this recording in a form Lectern does not download.");
    for (const message of [long, big, stream]) {
      expect(message.retry).toBe(false);
      expect(message.error).toBe(true);
    }
  });

  it("say, when no plan covers the lecture, what the design says", () => {
    const message = failureMessage({ kind: "noPlan" });
    expect(message.title).toBe("No plan covers this lecture");
    expect(message.body).toBe(
      "To transcribe this lecture, pick a plan. Everything you have already transcribed stays here.",
    );
    expect(message.retry).toBe(false);
  });

  it("say the same for a recording the site no longer has as for any other failure", () => {
    const detail = "yt-dlp stopped: ERROR: HTTP Error 404: Not Found";
    expect(failureMessage({ kind: "notFound", detail })).toEqual(failureMessage({ kind: "other", detail }));
  });

  it("offer only actions the window knows, each with its words", () => {
    const known = [
      ...["logIn", "useBrowserLogin", "useAnotherBrowser", "openSystemSettings", "pasteLink"],
      ...["tryAgain", "downloadApp", "downloadModel", "backToLectures"],
    ];
    for (const { kind, buttons } of shared) {
      for (const { action, label } of buttons) {
        expect(known, `${kind}: ${action}`).toContain(action);
        expect(label, kind).not.toBe("");
      }
    }
    // The plan panel has its own buttons; every other failure leads somewhere.
    expect(shared.filter(({ buttons }) => buttons.length === 0).map(({ kind }) => kind)).toEqual(["noPlan"]);
  });

  it("say the files were deleted only when Rust says so", () => {
    for (const kind of ["other", "notFound"] as const) {
      expect(failureMessage({ kind, detail: "the site did not answer", filesDeleted: true }).body).toBe(
        "The site did not answer. Nothing was uploaded, and the files Lectern made were deleted.",
      );
      expect(failureMessage({ kind, detail: "the site did not answer", filesDeleted: false }).body).toBe("The site did not answer.");
    }
  });

  it("show other details as given, without filling braces in them", () => {
    expect(failureMessage({ kind: "other", detail: "unreadable output: expected {host}" }).body).toBe(
      "Unreadable output: expected {host}.",
    );
    expect(failureMessage({ kind: "other", detail: "" }).body).toBe("Something went wrong.");
  });
});
