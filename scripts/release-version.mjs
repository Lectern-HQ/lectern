// The parts of scripts/release.sh that edit or read files, as small functions:
//   node scripts/release-version.mjs compare <version> <current>   prints newer or same
//   node scripts/release-version.mjs notes <name> <CHANGELOG.md>   prints a section's text
//   node scripts/release-version.mjs bump <checkout> <version> <YYYY-MM-DD>
//   node scripts/release-version.mjs feed <latest.json> <version> <DMG SHA-256>   prints dmg_url
//   node scripts/release-version.mjs add-windows <latest.json> <version> <installer> <.sig>   prints the feed
//   node scripts/release-version.mjs windows <latest.json> <version> <.sig>   prints the installer's url
//   node scripts/release-version.mjs test-build <tauri.conf.json> <test feed url> [<test version>]
//   node scripts/release-version.mjs test-feed <installer url> <.sig>   prints the test feed
// `compare` refuses a version that is not X.Y.Z or is older than the current one. `bump`
// sets the version in the app's four version files and releases the changelog's [Unreleased]
// section as that version. `feed` refuses a feed that names another version or DMG, or does
// not offer the update to both kinds of Mac. `add-windows` adds the Windows installer to the
// feed, next to the Mac archive, refusing a signature not bound to the version; `windows`
// refuses a feed that does not offer the installer with that signature. `test-build` points
// an update test build at a test feed, and with a version builds it as that pre-release
// (windows-build.yml); `test-feed` makes that feed for one signed test installer
// (scripts/update-test.sh). See "Testing a Windows update" in docs/RELEASING.md.
// Tested by scripts/release-version.test.mjs.
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

/** How to run this script. */
const USAGE = `usage: release-version.mjs compare <version> <current>
       release-version.mjs notes <name> <CHANGELOG.md>
       release-version.mjs bump <checkout> <version> <YYYY-MM-DD>
       release-version.mjs feed <latest.json> <version> <DMG SHA-256>
       release-version.mjs add-windows <latest.json> <version> <installer> <.sig>
       release-version.mjs windows <latest.json> <version> <.sig>
       release-version.mjs test-build <tauri.conf.json> <test feed url> [<test version>]
       release-version.mjs test-feed <installer url> <.sig>`;
/** A version as the app is numbered: X.Y.Z, without leading zeros or a pre-release. */
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
/** An update test build's version: X.Y.Z and a pre-release label, as `0.4.3-test.1`; group 1 is X.Y.Z. */
const TEST_VERSION = /^((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))-[0-9A-Za-z.-]+$/;
/** A release day, as the changelog writes it. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A `"version": "..."` line of a JSON file. */
const JSON_VERSION = /("version": ")[^"]*(")/g;
/** The `version = "..."` line of Cargo.toml's [package] table. */
const CARGO_VERSION = /^(\[package\]\n(?:(?!\[).*\n)*?version = ")[^"]*(")/m;
/** The changelog's link for [Unreleased]: the previous version, compared with HEAD. */
const UNRELEASED_LINK = /^\[Unreleased\]: (.*)\/compare\/v([^.\s]+\.[^.\s]+\.[^.\s]+)\.\.\.HEAD$/m;
/**
 * The updater's names for the Macs the one universal archive is for: Apple Silicon first, the
 * platform whose DMG fields the website reads, then Intel.
 */
export const PLATFORMS = ["darwin-aarch64", "darwin-x86_64"];
/** The updater's name for 64-bit Windows, whose update is the NSIS installer itself. */
export const WINDOWS = "windows-x86_64";

/** Throws `message` as the error the command line prints. */
function fail(message) {
  throw new Error(message);
}

/** The numbers of version `text`; throws if it is not X.Y.Z. */
function parts(text) {
  const match = SEMVER.exec(text ?? "");
  if (!match) fail(`${text} is not a version X.Y.Z`);
  return match.slice(1).map(Number);
}

/** "newer" if `version` comes after `current`, "same" if they are equal; throws if it is older. */
export function compareVersions(version, current) {
  const [a, b] = [parts(version), parts(current)];
  const diff = a.map((n, i) => n - b[i]).find((d) => d !== 0) ?? 0;
  if (diff < 0) fail(`${version} is older than the current version ${current}`);
  return diff > 0 ? "newer" : "same";
}

/** The text of the `## [name]` section of `changelog`, without its heading. */
export function notesFor(name, changelog) {
  const heading = `## [${name}]`;
  const start = changelog.indexOf(heading);
  if (start < 0) return "";
  const body = changelog.slice(changelog.indexOf("\n", start) + 1);
  const end = body.search(/^## \[|^\[[^\]]+\]: /m);
  return (end < 0 ? body : body.slice(0, end)).trim();
}

/**
 * `changelog` with its [Unreleased] section released as `version` on `day`: a new empty
 * [Unreleased] above it, and the compare links moved on. Throws if a part is missing.
 */
export function releaseChangelog(changelog, version, day) {
  parts(version);
  if (!DAY.test(day)) fail(`${day} is not a day YYYY-MM-DD`);
  if (!notesFor("Unreleased", changelog)) fail("CHANGELOG.md's [Unreleased] section is empty");
  if (changelog.includes(`## [${version}]`)) fail(`CHANGELOG.md already has a section for ${version}`);
  const link = UNRELEASED_LINK.exec(changelog);
  if (!link) fail("CHANGELOG.md has no [Unreleased] compare link ending in ...HEAD");
  const [line, base, previous] = link;
  const links = `[Unreleased]: ${base}/compare/v${version}...HEAD\n[${version}]: ${base}/compare/v${previous}...v${version}`;
  return changelog
    .replace("## [Unreleased]\n", `## [Unreleased]\n\n## [${version}] - ${day}\n`)
    .replace(line, links);
}

/** `text` with its first `count` `"version"` lines set to `version`; throws if it has fewer. */
export function setJsonVersion(text, version, count = 1) {
  let found = 0;
  const next = text.replace(JSON_VERSION, (line, start, end) => {
    found += 1;
    return found <= count ? `${start}${version}${end}` : line;
  });
  if (found < count) fail(`found ${found} "version" lines, expected ${count}`);
  return next;
}

/** Cargo.toml's `text` with its package's version set to `version`; throws if it has none. */
export function setCargoVersion(text, version) {
  if (!CARGO_VERSION.test(text)) fail("Cargo.toml has no version in its [package] table");
  return text.replace(CARGO_VERSION, `$1${version}$2`);
}

/** Each file `bump` edits, relative to the checkout, with the edit it makes for `version`. */
function edits(version, day) {
  return [
    ["app/package.json", (text) => setJsonVersion(text, version)],
    // The lock file names the version twice: at its top and for the package itself ("").
    ["app/package-lock.json", (text) => setJsonVersion(text, version, 2)],
    ["app/src-tauri/tauri.conf.json", (text) => setJsonVersion(text, version)],
    ["app/src-tauri/Cargo.toml", (text) => setCargoVersion(text, version)],
    ["CHANGELOG.md", (text) => releaseChangelog(text, version, day)],
  ];
}

/** Sets `version` in the checkout at `root`, releasing the changelog on `day`. Writes nothing if an edit fails. */
export function bump(root, version, day) {
  parts(version);
  const files = edits(version, day).map(([path, edit]) => [join(root, path), edit(readFileSync(join(root, path), "utf8"))]);
  files.forEach(([path, text]) => writeFileSync(path, text));
}

/**
 * The DMG's link in `feed` (latest.json, parsed); throws unless it names `version` and the
 * DMG's `sha256`, and offers the same archive on every platform of PLATFORMS.
 */
export function checkFeed(feed, version, sha256) {
  checkVersion(feed, version);
  const platform = feed.platforms?.[PLATFORMS[0]] ?? {};
  const missing = PLATFORMS.filter((name) => !feed.platforms?.[name]?.url || feed.platforms[name].url !== platform.url);
  if (missing.length) fail(`the feed does not offer the archive to ${missing.join(", ")}`);
  if (platform.dmg_sha256 !== sha256) {
    fail(`the feed gives the DMG's SHA-256 as ${platform.dmg_sha256 ?? "nothing"}, not ${sha256}`);
  }
  if (!platform.dmg_url) fail("the feed has no dmg_url");
  return platform.dmg_url;
}

/**
 * The version a `.sig` file (base64, as `tauri signer sign` writes it) is bound to: the
 * `version:` field of its trusted comment, which the signature covers. Undefined if it has none.
 */
export function signedVersion(signature) {
  const prefix = "trusted comment: ";
  const comment = Buffer.from(signature, "base64")
    .toString("utf8")
    .split("\n")
    .find((line) => line.startsWith(prefix));
  const field = comment?.slice(prefix.length).split("\t").find((f) => f.startsWith("version:"));
  return field?.slice("version:".length);
}

/** Throws unless `signature` is bound to `version`: the app (requireSignedVersion) refuses any other. */
export function checkSigned(signature, version, what) {
  const signed = signedVersion(signature);
  if (signed !== version) fail(`${what} is signed for ${signed ?? "no version"}, not ${version}: sign it with --app-version ${version}`);
}

/** The link of the file at `path` once uploaded next to `url`, in the same release. */
export function nextTo(url, path) {
  return new URL(encodeURIComponent(basename(path)), url).href;
}

/** Throws unless `feed` (latest.json, parsed) names `version`. */
function checkVersion(feed, version) {
  if (feed?.version !== version) fail(`the feed names ${feed?.version ?? "no version"}, not ${version}`);
}

/**
 * `feed` for `version` with the Windows installer at `installer` (its path; it is uploaded
 * next to the Mac archive) and its update `signature`; throws if the signature is not bound
 * to `version` or the feed has no Mac archive to put it next to.
 */
export function withWindows(feed, version, installer, signature) {
  checkVersion(feed, version);
  checkSigned(signature, version, "the Windows installer");
  const archive = feed.platforms?.[PLATFORMS[0]]?.url;
  if (!archive) fail("the feed has no Mac archive to put the Windows installer next to");
  return { ...feed, platforms: { ...feed.platforms, [WINDOWS]: { url: nextTo(archive, installer), signature } } };
}

/** The Windows installer's link in `feed`; throws unless it names `version` and offers it with `signature`. */
export function checkWindows(feed, version, signature) {
  checkVersion(feed, version);
  const entry = feed.platforms?.[WINDOWS];
  if (!entry?.url || entry.signature !== signature) fail(`the feed does not offer this Windows installer as ${WINDOWS}`);
  return entry.url;
}

/**
 * `config` (tauri.conf.json, parsed) for an update test build: its updater checks `feed`
 * instead of the live feed and, with `version`, it is built as that version. Throws unless
 * `feed` is an https link other than the live feed, and `version` a pre-release (so it is
 * never taken for a release) whose X.Y.Z is newer than the config's.
 */
export function testBuild(config, feed, version) {
  if (!URL.canParse(feed) || new URL(feed).protocol !== "https:") fail(`${feed} is not an https link`);
  if ((config.plugins?.updater?.endpoints ?? []).includes(feed)) fail(`${feed} is the live feed: a test build needs a feed of its own`);
  const updater = { ...config.plugins?.updater, endpoints: [feed] };
  const build = { ...config, plugins: { ...config.plugins, updater } };
  if (!version) return build;
  const match = TEST_VERSION.exec(version);
  if (!match) fail(`${version} is not a test version X.Y.Z-<label>, such as 0.4.3-test.1`);
  if (compareVersions(match[1], config.version) !== "newer") fail(`${version} is not newer than ${config.version}`);
  return { ...build, version };
}

/**
 * The test feed for the Windows installer at `url` with its update `signature`, published
 * at `date` (ISO): it announces the test version the signature is bound to. Throws if that
 * is not a test version, so a release's installer never goes on the test feed by mistake.
 */
export function testFeed(url, signature, date) {
  const version = signedVersion(signature);
  if (!TEST_VERSION.test(version ?? "")) fail(`the installer is signed for ${version ?? "no version"}, not a test version such as 0.4.3-test.1`);
  const notes = "A test build, to check that Lectern updates itself on Windows.";
  return { version, notes, pub_date: date, platforms: { [WINDOWS]: { url, signature } } };
}

/** Writes `config` (tauri.conf.json at `path`) as an update test build: see [`testBuild`]. */
function writeTestBuild(path, feed, version) {
  const config = testBuild(JSON.parse(readFileSync(path, "utf8")), feed, version);
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  return "";
}

/** Runs the command in `args` (as given on the command line); returns what it prints. */
export function main(args) {
  const [command, ...rest] = args;
  const known = { compare: 2, notes: 2, bump: 3, feed: 3, "add-windows": 4, windows: 3, "test-build": [2, 3], "test-feed": 2 };
  if (![known[command]].flat().includes(rest.length) || rest.some((arg) => !arg)) fail(USAGE);
  if (command === "compare") return compareVersions(rest[0], rest[1]);
  if (command === "notes") return notesFor(rest[0], readFileSync(rest[1], "utf8"));
  if (command === "bump") return bump(rest[0], rest[1], rest[2]) ?? "";
  if (command === "test-build") return writeTestBuild(rest[0], rest[1], rest[2]);
  const read = (path) => readFileSync(path, "utf8").trim();
  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  if (command === "test-feed") return JSON.stringify(testFeed(rest[0], read(rest[1]), now), null, 2);
  const feed = JSON.parse(readFileSync(rest[0], "utf8"));
  if (command === "add-windows") return JSON.stringify(withWindows(feed, rest[1], rest[2], read(rest[3])), null, 2);
  if (command === "windows") return checkWindows(feed, rest[1], read(rest[2]));
  return checkFeed(feed, rest[1], rest[2]);
}

if (import.meta.main) {
  try {
    const out = main(process.argv.slice(2));
    if (out) console.log(out);
  } catch (error) {
    console.error(`release-version: ${error.message}`);
    process.exit(1);
  }
}
