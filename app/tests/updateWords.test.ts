import { afterEach, describe, expect, it } from "vitest";

import type { UpdateProblem } from "../src/api/tauri";
import type { Updates } from "../src/hooks/useUpdate";
import { setPlatform } from "../src/job/platform";
import { checkLabel, checkMessage, checkProblem, offersDownload, updateView } from "../src/job/updateView";

/** The updates of a failed install, as the hook holds them. */
function failedWith(problem: UpdateProblem): Updates {
  const nothing = () => undefined;
  return { status: { kind: "available", version: "0.5.0" }, problem, install: nothing, cancel: nothing, check: nothing };
}

describe("a failed update install (#340)", () => {
  afterEach(() => setPlatform("macos"));

  it("asks to check the connection only when the server could not be reached", () => {
    const view = updateView(failedWith("offline"), "0.5.0");
    expect(view.title).toBe("Lectern 0.5.0 could not be installed");
    expect(view.body).toBe(
      "Check your internet connection, then try again. Lectern keeps working with the version you have.",
    );
    expect(view.action).toBe("Retry");
    expect(view.download).toBe(false);
  });

  it("says a copy that cannot check updates cannot update itself, with the download and no Retry", () => {
    const view = updateView(failedWith("cannotVerify"), "0.5.0");
    expect(view.body).toContain("This copy of Lectern cannot update itself.");
    expect(view.body).toContain("download the latest version from lecternstudy.com");
    expect(view.body).not.toContain("internet");
    expect(view.action).toBeUndefined();
    expect(view.download).toBe(true);
  });

  it("says how to fix an app it cannot replace, on each system", () => {
    const mac = updateView(failedWith("cannotReplace"), "0.5.0");
    expect(mac.body).toContain("Move Lectern to your Applications folder");
    expect(mac.action).toBe("Retry");
    expect(mac.download).toBe(true);
    setPlatform("windows");
    const pc = updateView(failedWith("cannotReplace"), "0.5.0");
    expect(pc.body).toContain("could not start the update's installer");
    expect(pc.body).not.toContain("Applications");
  });

  it("says something short with the download for anything else", () => {
    const view = updateView(failedWith("other"), "0.5.0");
    expect(view.body).toContain("Something went wrong.");
    expect(view.body).not.toContain("internet");
    expect(view.action).toBe("Retry");
    expect(view.download).toBe(true);
  });
});

describe("a failed update check", () => {
  it("names the reason Rust gives, and offers the download for all but a connection problem", () => {
    const offline = { kind: "failed", problem: "offline" } as const;
    expect(checkMessage(offline)).toBe(
      "Lectern could not check for updates. Check your internet connection, then try again.",
    );
    expect(checkLabel(offline)).toBe("Retry");
    expect(offersDownload(checkProblem(offline))).toBe(false);
    const other = { kind: "failed", problem: "other" } as const;
    expect(checkMessage(other)).toContain("Something went wrong.");
    expect(offersDownload(checkProblem(other))).toBe(true);
  });

  it("counts no answer from Rust as another problem, and a finished check as none", () => {
    expect(checkProblem(null)).toBe("other");
    expect(checkProblem(undefined)).toBeUndefined();
    expect(checkProblem({ kind: "upToDate" })).toBeUndefined();
    expect(offersDownload(undefined)).toBe(false);
    expect(checkLabel({ kind: "upToDate" })).toBe("Check for updates");
  });
});
