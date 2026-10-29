// Prints the update feed's latest.json for one version, as the app's updater reads it:
//   node scripts/latest-json.mjs <version> <archive url> <archive .sig file> <CHANGELOG.md> <DMG>
// The notes are the changelog's section for that version, or empty if it has none yet
// (a test build from dev). The DMG's SHA-256 goes in as dmg_sha256, for the website's
// download page; it must be taken from the DMG as published, after stapling. Its link goes in
// as dmg_url: the DMG's file name in the release the archive is in, where
// scripts/publish-update.sh uploads both, so the website never guesses it. It refuses a
// signature that is not bound to <version>, since the app would refuse that update
// (requireSignedVersion). Run by scripts/release-macos.sh; tested by
// scripts/latest-json.test.mjs.
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { basename } from "node:path";
import { pipeline } from "node:stream/promises";

/** How to run this script. */
const USAGE = "usage: latest-json.mjs <version> <archive url> <archive .sig file> <CHANGELOG.md> <DMG>";
/** The updater's name for the one platform there is a build for. */
const PLATFORM = "darwin-aarch64";

/** Prints `message` to stderr and stops with a failure. */
function fail(message) {
  console.error(`latest-json: ${message}`);
  process.exit(1);
}

/** The text of the `## [version]` section of `changelog`, without its heading. */
function notesFor(version, changelog) {
  const heading = `## [${version}]`;
  const start = changelog.indexOf(heading);
  if (start < 0) return "";
  const body = changelog.slice(changelog.indexOf("\n", start) + 1);
  const end = body.search(/^## \[|^\[[^\]]+\]: /m);
  return (end < 0 ? body : body.slice(0, end)).trim();
}

/**
 * The version a `.sig` file (base64, as `tauri signer sign` writes it) is bound to: the
 * `version:` field of its trusted comment, which the signature covers. Undefined if it has none.
 */
function signedVersion(signature) {
  const prefix = "trusted comment: ";
  const comment = Buffer.from(signature, "base64")
    .toString("utf8")
    .split("\n")
    .find((line) => line.startsWith(prefix));
  const field = comment?.slice(prefix.length).split("\t").find((f) => f.startsWith("version:"));
  return field?.slice("version:".length);
}

/** The SHA-256 of the file at `path`, in lower-case hex, read as a stream. */
async function sha256Of(path) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

/** The DMG's link: its file name next to the archive at `archiveUrl`, in the same release. */
function dmgUrlNextTo(archiveUrl, dmgPath) {
  return new URL(encodeURIComponent(basename(dmgPath)), archiveUrl).href;
}

/** The SHA-256 of the DMG at `path`; stops with its path if it is missing, not a file, or cannot be read. */
async function dmgSha256(path) {
  const stats = statSync(path, { throwIfNoEntry: false });
  if (!stats) fail(`the DMG ${path} is missing`);
  if (!stats.isFile()) fail(`the DMG ${path} is not a file`);
  try {
    return await sha256Of(path);
  } catch (error) {
    return fail(`could not read the DMG ${path}: ${error.message}`);
  }
}

const [version, url, signatureFile, changelogFile, dmgFile] = process.argv.slice(2);
if (!version || !url || !signatureFile || !changelogFile || !dmgFile) {
  console.error(USAGE);
  process.exit(1);
}
const signature = readFileSync(signatureFile, "utf8").trim();
const signed = signedVersion(signature);
// The app (requireSignedVersion) refuses an update whose signature names another version or none.
if (signed !== version) fail(`the archive is signed for ${signed ?? "no version"}, not ${version}: sign it with --app-version ${version}`);
const notes = notesFor(version, readFileSync(changelogFile, "utf8"));
if (!notes) console.error(`latest-json: CHANGELOG.md has no section for ${version}; the notes are empty`);
const feed = {
  version,
  notes,
  pub_date: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
  platforms: {
    [PLATFORM]: { url, signature, dmg_sha256: await dmgSha256(dmgFile), dmg_url: dmgUrlNextTo(url, dmgFile) },
  },
};
console.log(JSON.stringify(feed, null, 2));
