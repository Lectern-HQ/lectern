// Tests for scripts/latest-json.mjs, run by scripts/check.sh with `node --test`. Each test
// runs the script on files in a fresh temporary folder, as scripts/release-macos.sh does,
// and the folder is removed after it.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";

/** The script under test. */
const SCRIPT = join(import.meta.dirname, "latest-json.mjs");
/** The version the feed is made for. */
const VERSION = "0.2.0";
/** The update archive's address in the feed, in the release the DMG is uploaded to. */
const ARCHIVE_URL = "https://example.com/releases/download/v0.2.0/Lectern_mac_universal.app.tar.gz";
/** What the fake DMG holds. */
const DMG_BYTES = "not a real disk image, only bytes to hash\n";
/** What the website accepts as a SHA-256. */
const SHA256_HEX = /^[0-9a-f]{64}$/;
/** File mode that lets nobody read the file. */
const NO_ACCESS = 0o000;

/** A `.sig` file's content as `tauri signer sign` writes it (base64 of the minisign text), with
 *  `fields` after the timestamp in its trusted comment; the script reads it, never verifies it. */
function signatureWith(fields) {
  const text = `untrusted comment: signature from tauri secret key\nRUQ=\ntrusted comment: timestamp:1\tfile:app.tar.gz${fields}\nAA==\n`;
  return Buffer.from(text).toString("base64");
}

/** A signature bound to `version`, as `tauri signer sign --app-version <version>` makes. */
const signatureFor = (version) => signatureWith(`\tversion:${version}`);

/** The temporary folders made by the current test, removed after it. */
let folders = [];

afterEach(() => {
  folders.forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  folders = [];
});

/** A temporary folder with `signature`, a changelog and a DMG; returns their paths. */
function fixtures(signature = signatureFor(VERSION)) {
  const dir = mkdtempSync(join(tmpdir(), "latest-json-"));
  folders = [...folders, dir];
  const files = { dir, sig: join(dir, "app.tar.gz.sig"), changelog: join(dir, "CHANGELOG.md"), dmg: join(dir, "Lectern.dmg") };
  writeFileSync(files.sig, `${signature}\n`);
  writeFileSync(files.changelog, `# Changelog\n\n## [${VERSION}] - 2026-11-01\n\n- A change.\n`);
  writeFileSync(files.dmg, DMG_BYTES);
  return files;
}

/** Runs latest-json.mjs on `files` with `dmg` as the DMG; returns its status, stdout and stderr. */
function run(files, dmg) {
  const args = [VERSION, ARCHIVE_URL, files.sig, files.changelog, ...(dmg === undefined ? [] : [dmg])];
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
}

/** Asserts that `result` failed with stderr matching `message` and printed no feed. */
function assertStopped(result, message) {
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, message);
  assert.equal(result.stdout, "");
}

test("writes the DMG's SHA-256 into the darwin-aarch64 platform", () => {
  const files = fixtures();
  const result = run(files, files.dmg);
  assert.equal(result.status, 0, result.stderr);
  const platform = JSON.parse(result.stdout).platforms["darwin-aarch64"];
  assert.equal(platform.dmg_sha256, createHash("sha256").update(DMG_BYTES).digest("hex"));
  assert.match(platform.dmg_sha256, SHA256_HEX);
  assert.equal(platform.url, ARCHIVE_URL);
  assert.equal(platform.signature, signatureFor(VERSION));
});

test("offers the same universal archive to Apple Silicon and Intel Macs", () => {
  const files = fixtures();
  const result = run(files, files.dmg);
  assert.equal(result.status, 0, result.stderr);
  const { platforms } = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(platforms), ["darwin-aarch64", "darwin-x86_64"]);
  assert.deepEqual(platforms["darwin-x86_64"], platforms["darwin-aarch64"]);
});

test("writes the DMG's link: its file name in the release the archive is in", () => {
  const files = fixtures();
  const dmg = join(files.dir, "Lectern_mac_universal.dmg");
  writeFileSync(dmg, DMG_BYTES);
  const result = run(files, dmg);
  assert.equal(result.status, 0, result.stderr);
  const platform = JSON.parse(result.stdout).platforms["darwin-aarch64"];
  assert.equal(platform.dmg_url, "https://example.com/releases/download/v0.2.0/Lectern_mac_universal.dmg");
});

test("stops, and writes no feed, when the archive is signed for another version", () => {
  const files = fixtures(signatureFor("0.1.0"));
  assertStopped(run(files, files.dmg), /signed for 0\.1\.0, not 0\.2\.0: sign it with --app-version 0\.2\.0/);
});

test("stops when the signature names no version", () => {
  const files = fixtures(signatureWith(""));
  assertStopped(run(files, files.dmg), /signed for no version, not 0\.2\.0/);
});

test("stops with the path, and writes no feed, when the DMG is missing", () => {
  const files = fixtures();
  assertStopped(run(files, join(files.dir, "missing.dmg")), /missing\.dmg is missing/);
});

test("stops when the DMG is a folder, not a file", () => {
  const files = fixtures();
  const folder = join(files.dir, "folder.dmg");
  mkdirSync(folder);
  assertStopped(run(files, folder), /folder\.dmg is not a file/);
});

test("stops when the DMG cannot be read", () => {
  const files = fixtures();
  chmodSync(files.dmg, NO_ACCESS);
  assertStopped(run(files, files.dmg), /could not read the DMG .*Lectern\.dmg/);
});

test("prints the usage when the DMG argument is left out", () => {
  const files = fixtures();
  assertStopped(run(files, undefined), /usage: .*<DMG>/);
});
