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

describe("failure messages", () => {
  it("exist for every kind in the shared list, as full sentences", () => {
    for (const { kind } of shared) {
      const message = failureMessage({ kind, detail: "x", tool: "ffmpeg", browser: "Dia", host: "a.ch", unreadable: [] } as JobFailure);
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
      unreadable: ["Google Chrome", "Brave"],
    });
    expect(message).toEqual({
      title: "You are not logged in",
      body:
        "No browser is logged in to mediaserver.unige.ch. Log in to mediaserver.unige.ch in Arc, then retry. " +
        "Lectern could not check Google Chrome, Brave.",
      retry: true,
    });
  });

  it("use default words for an empty field and leave out a part whose field is empty", () => {
    const { body } = failureMessage({ kind: "notLoggedIn", host: "a.ch", browser: null, unreadable: [] });
    expect(body).toBe("No browser is logged in to a.ch. Log in to a.ch in your browser, then retry.");
  });

  it("say to open a lecture in the browser whose login expired", () => {
    const message = failureMessage({ kind: "sessionExpired", browser: "Dia" });
    expect(message.body).toMatch(/^Open any lecture in Dia, then retry\. If you just logged in/);
    expect(message.retry).toBe(true);
  });

  it("offer Retry only where trying again can help", () => {
    expect(failureMessage({ kind: "unsupportedSite" }).retry).toBe(false);
    expect(failureMessage({ kind: "protectedStream" }).retry).toBe(false);
    expect(failureMessage({ kind: "toolMissing", tool: "ffmpeg" }).body).toContain("(ffmpeg)");
    expect(failureMessage({ kind: "diskFull" }).retry).toBe(true);
  });

  it("show other details as given, without filling braces in them", () => {
    expect(failureMessage({ kind: "other", detail: "unreadable output: expected {host}" }).body).toBe(
      "Unreadable output: expected {host}.",
    );
    expect(failureMessage({ kind: "other", detail: "" }).body).toBe("Something went wrong.");
  });
});
