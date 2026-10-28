// Tests for scripts/latest-json.mjs, run by scripts/check.sh with `node --test`. Each test
// runs the script on files in a fresh temporary folder, as scripts/release-macos.sh does.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";

const SCRIPT = join(import.meta.dirname, "latest-json.mjs");
const VERSION = "0.2.0";
const URL = "https://example.com/Lectern_0.2.0_aarch64.app.tar.gz";
const DMG_BYTES = "not a real disk image, only bytes to hash\n";
const SHA256_HEX = /^[0-9a-f]{64}$/;

/** A temporary folder with a signature, a changelog and a DMG; returns their paths. */
function fixtures() {
  const dir = mkdtempSync(join(tmpdir(), "latest-json-"));
  const files = { sig: join(dir, "app.tar.gz.sig"), changelog: join(dir, "CHANGELOG.md"), dmg: join(dir, "Lectern.dmg") };
  writeFileSync(files.sig, "signature\n");
  writeFileSync(files.changelog, `# Changelog\n\n## [${VERSION}] - 2026-11-01\n\n- A change.\n`);
  writeFileSync(files.dmg, DMG_BYTES);
  return files;
}

/** Runs latest-json.mjs with `args`; returns its exit status, stdout and stderr. */
function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
}

test("writes the DMG's SHA-256 into the darwin-aarch64 platform", () => {
  const files = fixtures();
  const result = run([VERSION, URL, files.sig, files.changelog, files.dmg]);
  assert.equal(result.status, 0, result.stderr);
  const platform = JSON.parse(result.stdout).platforms["darwin-aarch64"];
  assert.equal(platform.dmg_sha256, createHash("sha256").update(DMG_BYTES).digest("hex"));
  assert.match(platform.dmg_sha256, SHA256_HEX);
  assert.equal(platform.url, URL);
  assert.equal(platform.signature, "signature");
});

test("stops with the path, and writes no feed, when the DMG is missing", () => {
  const files = fixtures();
  const missing = join(files.dmg, "..", "missing.dmg");
  const result = run([VERSION, URL, files.sig, files.changelog, missing]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /missing\.dmg/);
  assert.equal(result.stdout, "");
});

test("prints the usage when the DMG argument is left out", () => {
  const files = fixtures();
  const result = run([VERSION, URL, files.sig, files.changelog]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /usage: .*<DMG>/);
  assert.equal(result.stdout, "");
});
