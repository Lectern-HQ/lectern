// Tests for app/sidecars/build.mjs, run by scripts/check.sh with `node --test`. Only its
// pure parts run here (pins per platform, the release config, reading archive listings and
// Windows import tables); building the tools needs their toolchains and is checked by a run.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkListing,
  forPlatform,
  importedLibraries,
  isWindowsLibrary,
  loadedAtStart,
  missingArchitectures,
  releaseConfig,
  subsystemVersion,
} from "./build.mjs";

/** tools.json, as build.mjs reads it. */
const PINS = JSON.parse(readFileSync(join(import.meta.dirname, "tools.json"), "utf8"));
/** The tools as made on Windows. */
const WINDOWS_TOOLS = PINS.tools.map((tool) => forPlatform(tool, true));
/** A tool small enough for the listing tests. */
const ZIPPED = { program: "tool", unpackedSize: 100 };

/** A `zipinfo` listing of `lines` (each an entry's line), with its header and count. */
function listing(lines) {
  return ["Archive:  tool.zip", `Zip file size: 999 bytes, number of entries: ${lines.length}`, ...lines, "done"].join("\n");
}

/** A `zipinfo` line for `name`, `size` bytes, with `mode` (as zipped on Windows by default). */
function entry(name, size = 10, mode = "-rw----") {
  return `${mode}     2.0 fat     ${size} b- defN 26-Aug-19 23:32 ${name}`;
}

test("the Windows pins replace every macOS-only value", () => {
  const [ytDlp, , whisper] = WINDOWS_TOOLS;
  assert.equal(forPlatform(PINS, true).target, "x86_64-pc-windows-msvc");
  assert.match(ytDlp.url, /\/yt-dlp_win\.zip$/);
  assert.deepEqual(ytDlp.links, []);
  assert.equal(ytDlp.executable, "yt-dlp.exe");
  assert.match(ytDlp.source, /yt-dlp_win\.zip/);
  assert.equal(whisper.options.some((o) => /METAL|OSX/.test(o)), false);
  assert.ok(whisper.options.includes("-DCMAKE_EXE_LINKER_FLAGS=-static"));
});

test("Windows builds the same versions as macOS, yt-dlp from the same signed release", () => {
  for (const [mac, windows] of PINS.tools.map((tool, i) => [tool, WINDOWS_TOOLS[i]])) {
    assert.equal(windows.version, mac.version);
    assert.equal(windows.commit, mac.commit);
    assert.match(windows.sha256 ?? "", mac.sha256 ? /^[0-9a-f]{64}$/ : /^$/);
  }
  const [mac, windows] = [PINS.tools[0], WINDOWS_TOOLS[0]];
  assert.ok(windows.url.includes(`/download/${mac.version}/`));
  assert.equal(windows.sums, mac.sums);
  assert.equal(windows.keyFingerprint, mac.keyFingerprint);
});

test("macOS pins are left as they are", () => {
  assert.equal(forPlatform(PINS, false), PINS);
  assert.equal(forPlatform(PINS.tools[0], false).executable, "yt-dlp_macos");
});

test("the Windows release config makes an NSIS installer with no macOS signing", () => {
  const { bundle } = releaseConfig(WINDOWS_TOOLS, true);
  assert.deepEqual(bundle.targets, ["nsis"]);
  assert.equal(bundle.macOS, undefined);
  assert.deepEqual(bundle.externalBin, ["binaries/ffmpeg", "binaries/whisper-cli"]);
  assert.deepEqual(bundle.resources, { "binaries/licenses/": "licenses/", "binaries/yt-dlp/": "yt-dlp/" });
});

test("the macOS release config signs the app and keeps yt-dlp's folder as it is signed", () => {
  const { bundle } = releaseConfig(PINS.tools, false);
  assert.equal(bundle.targets, undefined);
  assert.equal(bundle.macOS.hardenedRuntime, true);
  assert.deepEqual(bundle.macOS.files, { "Resources/yt-dlp": "binaries/yt-dlp" });
  assert.deepEqual(bundle.resources, { "binaries/licenses/": "licenses/" });
});

test("an archive listing is read whether it was zipped on Windows or on Unix", () => {
  const lines = [entry("_internal/"), entry("yt-dlp.exe", 40, "-rwx---"), entry("a b.txt", 50, "-rw-r--r--")];
  assert.doesNotThrow(() => checkListing(ZIPPED, listing(lines)));
});

test("an archive listing is refused when an entry could not be read or is too big", () => {
  const unread = listing([entry("a")]).replace("number of entries: 1", "number of entries: 2");
  assert.throws(() => checkListing(ZIPPED, unread), /could not read every entry/);
  assert.throws(() => checkListing(ZIPPED, listing([entry("a", 60), entry("b", 60)])), /unpacks to 120 bytes/);
});

test("an archive entry may not unpack outside its folder or be a link", () => {
  for (const name of ["/etc/x", "../x", "a/../../x", "..\\x", "C:x"]) {
    assert.throws(() => checkListing(ZIPPED, listing([entry(name)])), /outside its folder/, name);
  }
  assert.throws(() => checkListing(ZIPPED, listing([entry("a", 10, "lrwxrwxrwx")])), /not a plain file/);
});

test("a Windows program's libraries and oldest Windows are read from objdump", () => {
  const dump = [
    "MajorSubsystemVersion\t6",
    "MinorSubsystemVersion\t2",
    "\tDLL Name: KERNEL32.dll",
    "\tDLL Name: api-ms-win-crt-runtime-l1-1-0.dll",
  ].join("\n");
  assert.deepEqual(importedLibraries(dump), ["KERNEL32.dll", "api-ms-win-crt-runtime-l1-1-0.dll"]);
  assert.equal(subsystemVersion(dump), "6.2");
  assert.equal(subsystemVersion("no header"), undefined);
});

test("only Windows' own libraries count as the system's", () => {
  const inSystem32 = (name) => ["kernel32.dll", "vcruntime140.dll"].includes(name.toLowerCase());
  assert.equal(isWindowsLibrary("KERNEL32.dll", inSystem32), true);
  assert.equal(isWindowsLibrary("api-ms-win-crt-heap-l1-1-0.dll", inSystem32), true);
  assert.equal(isWindowsLibrary("VCRUNTIME140.dll", inSystem32), false);
  assert.equal(isWindowsLibrary("libwinpthread-1.dll", inSystem32), false);
});

test("a library the program must load itself is refused in its import table, in any case", () => {
  assert.deepEqual(loadedAtStart(["KERNEL32.dll", "VULKAN-1.dll"], ["vulkan-1.dll"]), ["VULKAN-1.dll"]);
  assert.deepEqual(loadedAtStart(["KERNEL32.dll"], ["vulkan-1.dll"]), []);
  assert.deepEqual(loadedAtStart(["vulkan-1.dll"], []), []);
});

test("the Windows whisper.cpp uses Vulkan, loads vulkan-1.dll itself and ships the notices of the headers built in", () => {
  const whisper = WINDOWS_TOOLS.find((tool) => tool.program === "whisper-cli");
  assert.ok(whisper.options.includes("-DGGML_VULKAN=ON"));
  assert.ok(whisper.options.includes("-DCMAKE_EXE_LINKER_FLAGS=-static"));
  assert.deepEqual(whisper.loadedAtRunTime, ["vulkan-1.dll"]);
  for (const patch of whisper.patches) {
    assert.match(readFileSync(join(import.meta.dirname, patch), "utf8"), /DynamicLoader/);
  }
  for (const notice of whisper.notices) {
    assert.match(notice.url, /^https:\/\/raw\.githubusercontent\.com\/KhronosGroup\/[^/]+\/[0-9a-f]{40}\//);
    assert.match(notice.sha256, /^[0-9a-f]{64}$/);
  }
  // macOS builds no Vulkan and patches nothing.
  const mac = PINS.tools.find((tool) => tool.program === "whisper-cli");
  assert.equal(mac.patches, undefined);
  assert.equal(mac.options.includes("-DGGML_VULKAN=ON"), false);
});

test("the Windows whisper-cli has a manifest that makes it read paths as UTF-8", () => {
  const whisper = WINDOWS_TOOLS.find((tool) => tool.program === "whisper-cli");
  const [, manifest] = readFileSync(join(import.meta.dirname, whisper.resource), "utf8").match(/^1 24 "(.+)"/m);
  assert.match(readFileSync(join(import.meta.dirname, manifest), "utf8"), /<activeCodePage [^>]+>UTF-8</);
  // build.mjs links it with the flags of a release build.
  assert.ok(whisper.options.includes("-DCMAKE_BUILD_TYPE=Release"));
  assert.equal(PINS.tools.find((tool) => tool.program === "whisper-cli").resource, undefined);
});

test("a macOS program must hold every pinned architecture", () => {
  const wanted = Object.keys(PINS.architectures);
  assert.deepEqual(wanted, ["arm64", "x86_64"]);
  assert.deepEqual(missingArchitectures("x86_64 arm64\n", wanted), []);
  assert.deepEqual(missingArchitectures("arm64\n", wanted), ["x86_64"]);
  assert.deepEqual(missingArchitectures("", wanted), wanted);
});

test("the macOS tools are universal and whisper.cpp runs on the CPU, with nothing newer than AVX2, on Intel", () => {
  assert.equal(PINS.target, "universal-apple-darwin");
  const whisper = PINS.tools.find((tool) => tool.program === "whisper-cli");
  assert.equal(whisper.options.some((o) => o.startsWith("-DCMAKE_OSX_ARCHITECTURES")), false);
  assert.ok(whisper.architectureOptions.x86_64.includes("-DGGML_AVX512=OFF"));
  assert.ok(whisper.architectureOptions.x86_64.includes("-DGGML_AVX2=ON"));
  // Metal in the Intel half gave wrong text (macos-universal run 46293123035): the CPU only.
  assert.ok(whisper.architectureOptions.x86_64.includes("-DGGML_METAL=OFF"));
});
