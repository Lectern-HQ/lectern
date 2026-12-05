// Tests for scripts/release-version.mjs, run by scripts/check.sh with `node --test`. The
// functions run in this process; `bump` and the command line work on copies of the version
// files in a fresh temporary folder, removed after each test.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  bump,
  checkFeed,
  checkWindows,
  compareVersions,
  main,
  notesFor,
  releaseChangelog,
  setCargoVersion,
  setJsonVersion,
  signedVersion,
  testBuild,
  testFeed,
  withWindows,
} from "./release-version.mjs";

/** The script under test. */
const SCRIPT = join(import.meta.dirname, "release-version.mjs");
/** The day the tests release on. */
const DAY = "2026-11-09";
/** A DMG's SHA-256, as latest.json gives it. */
const SHA = "a".repeat(64);
/** The universal update archive's link, as latest.json gives it. */
const ARCHIVE = "https://example.com/v0.4.2/Lectern_mac_universal.app.tar.gz";

/** A feed for 0.4.2 offering ARCHIVE to both kinds of Mac, with `fields` (the DMG's) on each. */
function feedOf(fields) {
  const platform = { url: ARCHIVE, ...fields };
  return { version: "0.4.2", platforms: { "darwin-aarch64": platform, "darwin-x86_64": platform } };
}
/** A `.sig` file's content as `tauri signer sign` writes it (base64 of the minisign text),
 *  with `fields` after the file name in its trusted comment. */
function signatureWith(fields) {
  const text = `untrusted comment: signature from tauri secret key\nRUQ=\ntrusted comment: timestamp:1\tfile:Lectern_windows_setup.exe${fields}\nAA==\n`;
  return Buffer.from(text).toString("base64");
}
/** The Windows installer's signature, bound to 0.4.2 as `--app-version 0.4.2` makes it. */
const WINDOWS_SIG = signatureWith("\tversion:0.4.2");
/** The installer's path where release.sh keeps it, and its link next to ARCHIVE. */
const INSTALLER = "/bundle/updates/Lectern_windows_setup.exe";
const INSTALLER_URL = "https://example.com/v0.4.2/Lectern_windows_setup.exe";
/** Where the compare links point. */
const BASE = "https://github.com/Lectern-HQ/lectern";

/** A changelog at version 0.4.1 whose [Unreleased] section holds `unreleased`. */
function changelogWith(unreleased) {
  return `# Changelog\n\nIntro.\n\n## [Unreleased]\n${unreleased}\n## [0.4.1] - 2026-11-08\n\n### Added\n- Old.\n\n[Unreleased]: ${BASE}/compare/v0.4.1...HEAD\n[0.4.1]: ${BASE}/compare/v0.4.0...v0.4.1\n`;
}

/** The version files of a checkout at 0.4.1, shaped as the app's are. */
const FILES = {
  "app/package.json": `{\n  "name": "lectern-app",\n  "private": true,\n  "version": "0.4.1",\n  "type": "module"\n}\n`,
  "app/package-lock.json": `{\n  "name": "lectern-app",\n  "version": "0.4.1",\n  "lockfileVersion": 3,\n  "packages": {\n    "": {\n      "name": "lectern-app",\n      "version": "0.4.1"\n    },\n    "node_modules/react": {\n      "version": "19.3.0"\n    }\n  }\n}\n`,
  "app/src-tauri/tauri.conf.json": `{\n  "productName": "Lectern",\n  "version": "0.4.1",\n  "identifier": "com.lectern.app"\n}\n`,
  "app/src-tauri/Cargo.toml": `[package]\nname = "lectern"\nversion = "0.4.1"\nedition = "2021"\n\n[dependencies]\nserde = { version = "1" }\n`,
  "CHANGELOG.md": changelogWith("\n### Added\n- New.\n"),
};

/** The temporary folders made by the current test, removed after it. */
let folders = [];

afterEach(() => {
  folders.forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  folders = [];
});

/** A temporary checkout holding `files` (path to text); returns its path. */
function checkout(files = FILES) {
  const dir = mkdtempSync(join(tmpdir(), "release-version-"));
  folders = [...folders, dir];
  Object.entries(files).forEach(([path, text]) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  });
  return dir;
}

/** The text of `path` in the checkout `dir`. */
const read = (dir, path) => readFileSync(join(dir, path), "utf8");

test("compareVersions says newer for a later version and same for the current one", () => {
  assert.equal(compareVersions("0.4.2", "0.4.1"), "newer");
  assert.equal(compareVersions("0.5.0", "0.4.9"), "newer");
  assert.equal(compareVersions("1.0.0", "0.10.10"), "newer");
  assert.equal(compareVersions("0.10.0", "0.9.0"), "newer");
  assert.equal(compareVersions("0.4.1", "0.4.1"), "same");
});

test("compareVersions refuses an older version", () => {
  assert.throws(() => compareVersions("0.4.0", "0.4.1"), /0\.4\.0 is older than the current version 0\.4\.1/);
  assert.throws(() => compareVersions("0.3.9", "0.4.0"), /older/);
});

test("compareVersions refuses what is not X.Y.Z", () => {
  for (const bad of ["1.2", "v1.2.3", "1.2.3-beta", "01.2.3", "1.2.3.4", "", " 1.2.3", undefined]) {
    assert.throws(() => compareVersions(bad, "0.4.1"), /is not a version X\.Y\.Z/, String(bad));
  }
  assert.throws(() => compareVersions("0.4.2", "nope"), /nope is not a version/);
});

test("notesFor gives a section's text without its heading, or nothing", () => {
  const changelog = FILES["CHANGELOG.md"];
  assert.equal(notesFor("Unreleased", changelog), "### Added\n- New.");
  assert.equal(notesFor("0.4.1", changelog), "### Added\n- Old.");
  assert.equal(notesFor("0.9.9", changelog), "");
  assert.equal(notesFor("Unreleased", changelogWith("\n")), "");
  assert.equal(notesFor("1.0.0", "## [1.0.0] - 2026-01-01\n\n- Last.\n"), "- Last.");
});

test("releaseChangelog makes [Unreleased] the version and moves the compare links on", () => {
  const released = releaseChangelog(FILES["CHANGELOG.md"], "0.4.2", DAY);
  assert.equal(
    released,
    `# Changelog\n\nIntro.\n\n## [Unreleased]\n\n## [0.4.2] - ${DAY}\n\n### Added\n- New.\n\n## [0.4.1] - 2026-11-08\n\n### Added\n- Old.\n\n` +
      `[Unreleased]: ${BASE}/compare/v0.4.2...HEAD\n[0.4.2]: ${BASE}/compare/v0.4.1...v0.4.2\n[0.4.1]: ${BASE}/compare/v0.4.0...v0.4.1\n`,
  );
  assert.equal(notesFor("Unreleased", released), "");
  assert.equal(notesFor("0.4.2", released), "### Added\n- New.");
});

test("releaseChangelog refuses an empty [Unreleased], a version already there, a bad day and no link", () => {
  assert.throws(() => releaseChangelog(changelogWith("\n"), "0.4.2", DAY), /\[Unreleased\] section is empty/);
  assert.throws(() => releaseChangelog(FILES["CHANGELOG.md"], "0.4.1", DAY), /already has a section for 0\.4\.1/);
  assert.throws(() => releaseChangelog(FILES["CHANGELOG.md"], "0.4.2", "9 Nov 2026"), /not a day YYYY-MM-DD/);
  assert.throws(() => releaseChangelog(FILES["CHANGELOG.md"], "0.4", DAY), /not a version/);
  const noLink = FILES["CHANGELOG.md"].replace(/^\[Unreleased\]: .*\n/m, "");
  assert.throws(() => releaseChangelog(noLink, "0.4.2", DAY), /no \[Unreleased\] compare link/);
});

test("setJsonVersion sets only the first version lines, keeping the file's layout", () => {
  assert.equal(setJsonVersion(FILES["app/package.json"], "0.4.2"), FILES["app/package.json"].replace("0.4.1", "0.4.2"));
  const lock = JSON.parse(setJsonVersion(FILES["app/package-lock.json"], "0.4.2", 2));
  assert.equal(lock.version, "0.4.2");
  assert.equal(lock.packages[""].version, "0.4.2");
  assert.equal(lock.packages["node_modules/react"].version, "19.3.0");
});

test("setJsonVersion refuses a file with fewer version lines than asked", () => {
  assert.throws(() => setJsonVersion(`{ "name": "x" }`, "0.4.2"), /found 0 "version" lines, expected 1/);
  assert.throws(() => setJsonVersion(FILES["app/package.json"], "0.4.2", 2), /found 1 "version" lines, expected 2/);
});

test("setCargoVersion sets the package's version, not a dependency's", () => {
  const toml = setCargoVersion(FILES["app/src-tauri/Cargo.toml"], "0.4.2");
  assert.match(toml, /^\[package\]\nname = "lectern"\nversion = "0\.4\.2"\n/);
  assert.match(toml, /serde = \{ version = "1" \}/);
  assert.throws(() => setCargoVersion(`[dependencies]\nversion = "1"\n`, "0.4.2"), /no version in its \[package\] table/);
});

test("bump sets the version in the four version files and releases the changelog", () => {
  const dir = checkout();
  bump(dir, "0.4.2", DAY);
  assert.equal(JSON.parse(read(dir, "app/package.json")).version, "0.4.2");
  const lock = JSON.parse(read(dir, "app/package-lock.json"));
  assert.deepEqual([lock.version, lock.packages[""].version], ["0.4.2", "0.4.2"]);
  assert.equal(JSON.parse(read(dir, "app/src-tauri/tauri.conf.json")).version, "0.4.2");
  assert.match(read(dir, "app/src-tauri/Cargo.toml"), /^version = "0\.4\.2"$/m);
  assert.match(read(dir, "CHANGELOG.md"), /## \[Unreleased\]\n\n## \[0\.4\.2\] - 2026-11-09\n/);
});

test("bump writes nothing when one edit fails", () => {
  const dir = checkout({ ...FILES, "CHANGELOG.md": changelogWith("\n") });
  assert.throws(() => bump(dir, "0.4.2", DAY), /\[Unreleased\] section is empty/);
  Object.entries(FILES)
    .filter(([path]) => path !== "CHANGELOG.md")
    .forEach(([path, text]) => assert.equal(read(dir, path), text, path));
  assert.throws(() => bump(dir, "x", DAY), /not a version/);
});

test("checkFeed gives the DMG's link of a feed for this version and DMG", () => {
  const url = "https://example.com/v0.4.2/Lectern_mac_universal.dmg";
  assert.equal(checkFeed(feedOf({ dmg_sha256: SHA, dmg_url: url }), "0.4.2", SHA), url);
});

test("checkFeed refuses a feed that does not offer the same archive to both kinds of Mac", () => {
  const platform = { url: ARCHIVE, dmg_sha256: SHA, dmg_url: "u" };
  const intelOnly = { version: "0.4.2", platforms: { "darwin-x86_64": platform } };
  assert.throws(() => checkFeed(intelOnly, "0.4.2", SHA), /does not offer the archive to darwin-aarch64, darwin-x86_64/);
  const appleOnly = { version: "0.4.2", platforms: { "darwin-aarch64": platform } };
  assert.throws(() => checkFeed(appleOnly, "0.4.2", SHA), /does not offer the archive to darwin-x86_64$/);
  const other = { version: "0.4.2", platforms: { "darwin-aarch64": platform, "darwin-x86_64": { url: "other" } } };
  assert.throws(() => checkFeed(other, "0.4.2", SHA), /to darwin-x86_64$/);
});

test("checkFeed refuses another version, another DMG or no link", () => {
  const platform = { dmg_sha256: SHA, dmg_url: "https://example.com/x.dmg" };
  const feed = feedOf(platform);
  assert.throws(() => checkFeed({ ...feed, version: "0.4.1" }, "0.4.2", SHA), /names 0\.4\.1, not 0\.4\.2/);
  assert.throws(() => checkFeed(undefined, "0.4.2", SHA), /names no version/);
  assert.throws(() => checkFeed(feed, "0.4.2", "b".repeat(64)), /SHA-256 as a+, not b+/);
  assert.throws(() => checkFeed(feedOf({}), "0.4.2", SHA), /SHA-256 as nothing/);
  assert.throws(() => checkFeed(feedOf({ dmg_sha256: SHA }), "0.4.2", SHA), /no dmg_url/);
});

test("signedVersion reads the version a signature is bound to, or none", () => {
  assert.equal(signedVersion(WINDOWS_SIG), "0.4.2");
  assert.equal(signedVersion(signatureWith("")), undefined);
  assert.equal(signedVersion(""), undefined);
});

test("withWindows adds the installer next to the Mac archive, keeping the Mac entries", () => {
  const mac = feedOf({ dmg_sha256: SHA, dmg_url: "u" });
  const feed = withWindows(mac, "0.4.2", INSTALLER, WINDOWS_SIG);
  assert.deepEqual(feed.platforms["windows-x86_64"], { url: INSTALLER_URL, signature: WINDOWS_SIG });
  assert.deepEqual({ ...feed.platforms, "windows-x86_64": undefined }, { ...mac.platforms, "windows-x86_64": undefined });
  assert.equal(mac.platforms["windows-x86_64"], undefined, "the feed given is not changed");
  assert.equal(checkFeed(feed, "0.4.2", SHA), "u", "the Mac checks still pass");
});

test("withWindows refuses a signature for another version or none, another feed version and no Mac archive", () => {
  const mac = feedOf({ dmg_sha256: SHA, dmg_url: "u" });
  assert.throws(() => withWindows(mac, "0.4.2", INSTALLER, signatureWith("\tversion:0.4.1")), /Windows installer is signed for 0\.4\.1, not 0\.4\.2: sign it with --app-version 0\.4\.2/);
  assert.throws(() => withWindows(mac, "0.4.2", INSTALLER, signatureWith("")), /signed for no version/);
  assert.throws(() => withWindows({ ...mac, version: "0.4.1" }, "0.4.2", INSTALLER, WINDOWS_SIG), /names 0\.4\.1, not 0\.4\.2/);
  assert.throws(() => withWindows({ version: "0.4.2" }, "0.4.2", INSTALLER, WINDOWS_SIG), /no Mac archive/);
});

test("checkWindows gives the installer's link, and refuses a feed without it or with another signature", () => {
  const feed = withWindows(feedOf({}), "0.4.2", INSTALLER, WINDOWS_SIG);
  assert.equal(checkWindows(feed, "0.4.2", WINDOWS_SIG), INSTALLER_URL);
  assert.throws(() => checkWindows(feedOf({}), "0.4.2", WINDOWS_SIG), /does not offer this Windows installer as windows-x86_64/);
  assert.throws(() => checkWindows(feed, "0.4.2", signatureWith("\tversion:0.4.2\tx")), /does not offer this Windows installer/);
  assert.throws(() => checkWindows(feed, "0.4.3", WINDOWS_SIG), /names 0\.4\.2, not 0\.4\.3/);
});

/** tauri.conf.json as the app's, reduced to what an update test build changes. */
const CONFIG = { version: "0.4.2", plugins: { updater: { pubkey: "k", endpoints: ["https://example.com/updates/latest.json"] } } };
/** The test feed an update test build checks. */
const TEST_FEED = "https://example.com/updates/test/latest.json";

test("testBuild points the updater at the test feed and, with a version, builds as it", () => {
  const a = testBuild(CONFIG, TEST_FEED);
  assert.deepEqual(a, { version: "0.4.2", plugins: { updater: { pubkey: "k", endpoints: [TEST_FEED] } } });
  assert.equal(testBuild(CONFIG, TEST_FEED, "0.4.3-test.1").version, "0.4.3-test.1");
  assert.deepEqual(CONFIG.plugins.updater.endpoints, ["https://example.com/updates/latest.json"], "the config given is not changed");
});

test("testBuild refuses the live feed, a link that is not https, a release version and one not newer", () => {
  assert.throws(() => testBuild(CONFIG, CONFIG.plugins.updater.endpoints[0]), /is the live feed/);
  assert.throws(() => testBuild(CONFIG, "http://example.com/t.json"), /not an https link/);
  assert.throws(() => testBuild(CONFIG, "feed"), /not an https link/);
  assert.throws(() => testBuild(CONFIG, TEST_FEED, "0.4.3"), /not a test version X\.Y\.Z-<label>/);
  assert.throws(() => testBuild(CONFIG, TEST_FEED, "0.4.2-test.1"), /is not newer than 0\.4\.2/);
  assert.throws(() => testBuild(CONFIG, TEST_FEED, "0.4.1-test.1"), /older than the current version/);
});

test("testFeed offers the installer under windows-x86_64 as the test version it is signed for", () => {
  const signature = signatureWith("\tversion:0.4.3-test.1");
  assert.deepEqual(testFeed(INSTALLER_URL, signature, "2026-12-05T00:00:00Z"), {
    version: "0.4.3-test.1",
    notes: "A test build, to check that Lectern updates itself on Windows.",
    pub_date: "2026-12-05T00:00:00Z",
    platforms: { "windows-x86_64": { url: INSTALLER_URL, signature } },
  });
  assert.throws(() => testFeed(INSTALLER_URL, WINDOWS_SIG, "d"), /signed for 0\.4\.2, not a test version/);
  assert.throws(() => testFeed(INSTALLER_URL, signatureWith(""), "d"), /signed for no version/);
});

test("main runs each command and refuses a wrong command or count of arguments", () => {
  const dir = checkout();
  assert.equal(main(["compare", "0.4.2", "0.4.1"]), "newer");
  assert.equal(main(["notes", "0.4.1", join(dir, "CHANGELOG.md")]), "### Added\n- Old.");
  assert.equal(main(["bump", dir, "0.4.2", DAY]), "");
  assert.equal(JSON.parse(read(dir, "app/package.json")).version, "0.4.2");
  const feed = join(dir, "latest.json");
  writeFileSync(feed, JSON.stringify(feedOf({ dmg_sha256: SHA, dmg_url: "u" })));
  assert.equal(main(["feed", feed, "0.4.2", SHA]), "u");
  const sig = join(dir, "setup.exe.sig");
  writeFileSync(sig, `${WINDOWS_SIG}\n`);
  const added = main(["add-windows", feed, "0.4.2", INSTALLER, sig]);
  assert.equal(JSON.parse(added).platforms["windows-x86_64"].signature, WINDOWS_SIG);
  writeFileSync(feed, added);
  assert.equal(main(["windows", feed, "0.4.2", sig]), INSTALLER_URL);
  const conf = join(dir, "app/src-tauri/tauri.conf.json");
  writeFileSync(conf, JSON.stringify(CONFIG));
  assert.equal(main(["test-build", conf, TEST_FEED, "0.4.3-test.1"]), "");
  assert.deepEqual(JSON.parse(read(dir, "app/src-tauri/tauri.conf.json")), { ...CONFIG, version: "0.4.3-test.1", plugins: { updater: { pubkey: "k", endpoints: [TEST_FEED] } } });
  writeFileSync(sig, signatureWith("\tversion:0.4.3-test.1"));
  assert.equal(JSON.parse(main(["test-feed", INSTALLER_URL, sig])).version, "0.4.3-test.1");
  for (const args of [[], ["compare", "0.4.2"], ["release", "a", "b"], ["notes", "", "x"], ["bump", dir, "0.4.3"], ["windows", feed, "0.4.2"], ["add-windows", feed, "0.4.2", sig], ["test-build", conf], ["test-feed", sig]]) {
    assert.throws(() => main(args), /usage: release-version\.mjs compare/, args.join(" "));
  }
});

test("the command line prints the result, or the error and fails", () => {
  const ok = spawnSync(process.execPath, [SCRIPT, "compare", "0.4.2", "0.4.1"], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, "newer\n");
  const empty = spawnSync(process.execPath, [SCRIPT, "notes", "9.9.9", join(checkout(), "CHANGELOG.md")], { encoding: "utf8" });
  assert.equal(empty.status, 0, empty.stderr);
  assert.equal(empty.stdout, "");
  const bad = spawnSync(process.execPath, [SCRIPT, "compare", "0.4.0", "0.4.1"], { encoding: "utf8" });
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, "");
  assert.match(bad.stderr, /^release-version: 0\.4\.0 is older than the current version 0\.4\.1\n$/);
});
