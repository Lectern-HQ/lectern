// The parts of scripts/release.sh that edit or read files, as small functions:
//   node scripts/release-version.mjs compare <version> <current>   prints newer or same
//   node scripts/release-version.mjs notes <name> <CHANGELOG.md>   prints a section's text
//   node scripts/release-version.mjs bump <checkout> <version> <YYYY-MM-DD>
//   node scripts/release-version.mjs feed <latest.json> <version> <DMG SHA-256>   prints dmg_url
// `compare` refuses a version that is not X.Y.Z or is older than the current one. `bump`
// sets the version in the app's four version files and releases the changelog's [Unreleased]
// section as that version. `feed` refuses a feed that names another version or DMG, or does
// not offer the update to both kinds of Mac.
// Tested by scripts/release-version.test.mjs.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** How to run this script. */
const USAGE = `usage: release-version.mjs compare <version> <current>
       release-version.mjs notes <name> <CHANGELOG.md>
       release-version.mjs bump <checkout> <version> <YYYY-MM-DD>
       release-version.mjs feed <latest.json> <version> <DMG SHA-256>`;
/** A version as the app is numbered: X.Y.Z, without leading zeros or a pre-release. */
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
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
  if (feed?.version !== version) fail(`the feed names ${feed?.version ?? "no version"}, not ${version}`);
  const platform = feed.platforms?.[PLATFORMS[0]] ?? {};
  const missing = PLATFORMS.filter((name) => !feed.platforms?.[name]?.url || feed.platforms[name].url !== platform.url);
  if (missing.length) fail(`the feed does not offer the archive to ${missing.join(", ")}`);
  if (platform.dmg_sha256 !== sha256) {
    fail(`the feed gives the DMG's SHA-256 as ${platform.dmg_sha256 ?? "nothing"}, not ${sha256}`);
  }
  if (!platform.dmg_url) fail("the feed has no dmg_url");
  return platform.dmg_url;
}

/** Runs the command in `args` (as given on the command line); returns what it prints. */
export function main(args) {
  const [command, ...rest] = args;
  const known = { compare: 2, notes: 2, bump: 3, feed: 3 };
  if (known[command] !== rest.length || rest.some((arg) => !arg)) fail(USAGE);
  if (command === "compare") return compareVersions(rest[0], rest[1]);
  if (command === "notes") return notesFor(rest[0], readFileSync(rest[1], "utf8"));
  if (command === "bump") return bump(rest[0], rest[1], rest[2]) ?? "";
  return checkFeed(JSON.parse(readFileSync(rest[0], "utf8")), rest[1], rest[2]);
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
