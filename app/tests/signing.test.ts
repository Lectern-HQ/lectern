/**
 * Library validation (macOS loading only libraries signed by Apple or by the app's own team)
 * stays on for the app and every bundled tool. yt-dlp, which once needed it off for the
 * Python its one-file build unpacked at run time, is now a folder build signed with the
 * app's own identity. This test fails if a tool's entitlements turn it off again.
 */

import { describe, expect, it } from "vitest";
import pins from "../sidecars/tools.json";

/** Every entitlements file in src-tauri, as text, keyed by its file name. */
const PLISTS = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../src-tauri/*.plist", { query: "?raw", import: "default", eager: true }),
  ).map(([path, text]) => [path.split("/").pop(), text]),
);
/** The entitlements file Tauri signs the app and the other tools with. */
const APP_ENTITLEMENTS = "Entitlements.plist";
/** The entitlement that turns library validation off. */
const NO_LIBRARY_VALIDATION = "com.apple.security.cs.disable-library-validation";

/** A tool as tools.json lists it, with only the fields this test reads. */
interface PinnedTool {
  /** The program's name, for example `yt-dlp`. */
  program: string;
  /** Its own entitlements file in src-tauri, when it is not signed with the app's. */
  entitlements?: string;
}

/** The entitlements a plist grants: its `<key>`s, comments left out. */
function granted(file: string): string[] {
  const text = PLISTS[file];
  if (text === undefined) throw new Error(`src-tauri/${file} does not exist`);
  const withoutComments = text.replace(/<!--[\s\S]*?-->/g, "");
  return [...withoutComments.matchAll(/<key>([^<]+)<\/key>/g)].map((match) => match[1]);
}

/** The entitlements file each tool is signed with, keyed by program. */
function entitlementsByTool(): Record<string, string> {
  const tools: PinnedTool[] = pins.tools;
  return Object.fromEntries(tools.map((tool) => [tool.program, tool.entitlements ?? APP_ENTITLEMENTS]));
}

describe("signing entitlements", () => {
  it("keep library validation on for the app and the tools Tauri signs", () => {
    expect(granted(APP_ENTITLEMENTS)).not.toContain(NO_LIBRARY_VALIDATION);
  });

  it("turn library validation off for no tool", () => {
    const withoutValidation = Object.entries(entitlementsByTool())
      .filter(([, file]) => granted(file).includes(NO_LIBRARY_VALIDATION))
      .map(([program]) => program);
    expect(withoutValidation).toEqual([]);
  });
});
