import { describe, expect, it } from "vitest";

import shared from "../shared/failures.json";
import { failureMessage, toFailure, type JobFailure } from "../src/job/failures";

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

/** What a failure without words of its own says first. */
const OTHER = "Lectern could not finish this lecture. If you are offline, connect to the internet, then try again.";

/** Whether `failure` offers to try again. */
const retries = (failure: JobFailure) => failureMessage(failure).buttons.some(({ action }) => action === "tryAgain");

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
        folder: "~/Uni",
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
    expect(message).toMatchObject({
      title: "Log in to your lecture site",
      body:
        "Lectern found no login for mediaserver.unige.ch in Arc. Log in here, or log in to the site in Arc, then try again. " +
        "Lectern could check Google Chrome, Firefox only with Full Disk Access, which lets an app read all " +
        "your files, Mail and Messages included. " +
        "Lectern could not check Brave.",
      buttons: [
        { action: "logIn", label: "Log in here" },
        { action: "tryAgain", label: "Try again" },
        { action: "useAnotherBrowser", label: "Use another browser" },
      ],
    });
  });

  it("say that a stopped lecture's files were deleted only when Rust says so", () => {
    expect(failureMessage({ kind: "cancelled", filesDeleted: true }).body).toBe("You stopped it. The files Lectern made were deleted.");
    expect(failureMessage({ kind: "cancelled", filesDeleted: false }).body).toBe("You stopped it.");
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
    expect(failureMessage({ kind: "browserOpen", browser: "Microsoft Edge" })).toMatchObject({
      title: "Close Microsoft Edge first",
      body: "Microsoft Edge is open and keeps its login locked. Close every Microsoft Edge window, then try again. Or log in here, inside Lectern.",
      buttons: [
        { action: "logIn", label: "Log in here" },
        { action: "tryAgain", label: "Microsoft Edge is closed, try again" },
      ],
    });
    const access = failureMessage({ kind: "needsAccess", browser: "Google Chrome" });
    expect(access.title).toBe("Lectern cannot read Google Chrome");
    expect(access.body).toMatch(/^Your Mac protects the login in Google Chrome\. The simplest way is to log in/);
    expect(access.body).toContain("all your files, Mail and Messages included");
    expect(access.buttons.map(({ action }) => action)).toEqual([
      ...["logIn", "tryAgain", "openSystemSettings", "useBrowserLogin"],
    ]);
    expect(failureMessage({ kind: "appBound", browser: "Google Chrome" }).title).toBe(
      "Google Chrome keeps its login to itself",
    );
    expect(failureMessage({ kind: "keychainDenied", browser: "Dia" }).body).toContain("Try again and choose Allow");
    const inside = failureMessage({ kind: "notLoggedInInside", browser: "Dia" });
    expect(inside.title).toBe("Log in to your lecture site");
    expect(inside.body).toMatch(/^Lectern could not read the login in Dia\. Lectern opens the site in a window of its own/);
    expect(failureMessage({ kind: "notLoggedInInside", browser: null }).body).toBe(
      "Lectern opens the site in a window of its own. You log in once, and Lectern keeps the login on this computer until you sign out.",
    );
    const expired = failureMessage({ kind: "insideLoginExpired" });
    expect(expired.title).toBe("Your login has expired");
    expect(expired.body).toBe("Log in to the site again, and Lectern goes on by itself.");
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
      expect(message.buttons[0].action, failure.kind).toBe("logIn");
      expect(`${message.title} ${message.body}`, failure.kind).not.toMatch(/cookies\.txt/);
    }
  });

  it("can be tried again wherever they lead to the browser's login in Settings, to go on after it", () => {
    const actions = shared.map(({ buttons }) => buttons.map(({ action }) => action));
    const toSettings = actions.filter((all) => all.includes("useAnotherBrowser") || all.includes("useBrowserLogin"));
    expect(toSettings).toHaveLength(4);
    for (const all of toSettings) expect(all).toContain("tryAgain");
  });

  it("say to log in again here, or in the browser whose login expired", () => {
    const message = failureMessage({ kind: "sessionExpired", browser: "Dia" });
    expect(message.body).toMatch(
      /^Log in to the site again here, and Lectern goes on by itself\. Or log in to it in Dia, then try again: Dia can take up to half a minute/,
    );
    expect(message.buttons.map(({ action }) => action)).toContain("tryAgain");
  });

  it("offer Retry only where trying again can help", () => {
    expect(retries({ kind: "unsupportedSite" })).toBe(false);
    expect(retries({ kind: "protectedStream" })).toBe(false);
    expect(failureMessage({ kind: "toolMissing", tool: "ffmpeg" }).body).toContain("(ffmpeg)");
    expect(retries({ kind: "diskFull" })).toBe(true);
  });

  it("say plainly that a processor too old for the speech model cannot be helped by Retry", () => {
    expect(failureMessage({ kind: "processorTooOld" })).toMatchObject({
      title: "This computer cannot transcribe",
      body: "Its processor is too old to run the speech model.",
      buttons: [{ action: "backToLectures", label: "Back to your lectures" }],
    });
  });

  it("name the folder that takes no transcript, and what to do about it", () => {
    expect(failureMessage({ kind: "folderUnusable", folder: "~/Documents/Lectern Transcripts" }).body).toBe(
      "This computer does not let Lectern write in Documents/Lectern Transcripts. Allow it in your computer's privacy settings, or choose another folder in Settings, then try again.",
    );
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
      expect(message.buttons).toEqual([{ action: "pasteLink", label: "Paste another link" }]);
    }
  });

  it("say, when no plan covers the lecture, what the design says", () => {
    const message = failureMessage({ kind: "noPlan" });
    expect(message.title).toBe("No plan covers this lecture");
    expect(message.body).toBe(
      "To transcribe this lecture, pick a plan. Everything you have already transcribed stays here.",
    );
    expect(message.buttons).toEqual([]);
  });

  it("say in plain words what happened and what to do before what the tool said", () => {
    const detail = "yt-dlp stopped: ERROR: HTTP Error 404: Not Found";
    expect(failureMessage({ kind: "notFound", detail })).toMatchObject({
      title: "No recording could be read at this link",
      body: `Check that the link opens the lecture, or try again later. What happened: ${detail}.`,
      buttons: [{ action: "tryAgain", label: "Try again" }],
    });
    expect(failureMessage({ kind: "other", detail })).toMatchObject({
      title: "The transcription stopped",
      body: `${OTHER} What happened: ${detail}.`,
      buttons: [{ action: "tryAgain", label: "Try again" }],
    });
  });

  it("say that the lecture site cannot be reached without a word of the tool's", () => {
    expect(failureMessage({ kind: "unreachable", filesDeleted: true })).toEqual({
      title: "The lecture site cannot be reached",
      body: "Check your internet connection, then try again. Nothing was uploaded, and the files Lectern made were deleted.",
      short: "Check your internet connection, then try again.",
      buttons: [{ action: "tryAgain", label: "Try again" }],
    });
    expect(failureMessage({ kind: "unreachable", filesDeleted: false }).body).toBe("Check your internet connection, then try again.");
  });

  it("offer only actions the window knows, each with its words", () => {
    const known = [
      ...["logIn", "useBrowserLogin", "useAnotherBrowser", "openSystemSettings", "pasteLink"],
      ...["tryAgain", "chooseFolder", "downloadApp", "downloadModel", "backToLectures"],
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
      const { body } = failureMessage({ kind, detail: "the site did not answer", filesDeleted: false });
      expect(body).toMatch(/ What happened: the site did not answer\.$/);
      expect(failureMessage({ kind, detail: "the site did not answer", filesDeleted: true }).body).toBe(
        `${body} Nothing was uploaded, and the files Lectern made were deleted.`,
      );
    }
  });

  it("show other details as given, without filling braces in them", () => {
    expect(failureMessage({ kind: "other", detail: "unreadable output: expected {host}" }).body).toBe(
      `${OTHER} What happened: unreadable output: expected {host}.`,
    );
    expect(failureMessage({ kind: "other", detail: "" }).body).toBe(OTHER);
  });

  it("say in one line why a lecture of the list did not work, without what comes after", () => {
    const short = (failure: JobFailure) => failureMessage(failure).short;
    expect(short({ kind: "protectedStream" })).toBe("The site protects this recording against downloading.");
    expect(short({ kind: "unsupportedSite" })).toBe("Lectern cannot download recordings from this site.");
    expect(short({ kind: "tooBig", maxBytes: 12e9 })).toBe("Lectern downloads recordings of up to 12 GB, and this one is larger.");
    expect(short({ kind: "notFound", detail: "the page is gone", filesDeleted: true })).toBe("No recording could be read at this link.");
  });

  it("say that one login is enough for all the lectures that wait", () => {
    const { body } = failureMessage({ kind: "notLoggedInInside", browser: null }, 4);
    expect(body).toBe(
      "Lectern opens the site in a window of its own. You log in once, and all 4 lectures go on by themselves. Lectern keeps the login on this computer until you sign out.",
    );
    expect(failureMessage({ kind: "diskFull" }, 4)).toEqual(failureMessage({ kind: "diskFull" }));
  });
});
