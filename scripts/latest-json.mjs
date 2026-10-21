// Prints the update feed's latest.json for one version, as the app's updater reads it:
//   node scripts/latest-json.mjs <version> <archive url> <archive .sig file> <CHANGELOG.md>
// The notes are the changelog's section for that version, or empty if it has none yet
// (a test build from dev). Run by scripts/release-macos.sh.
import { readFileSync } from "node:fs";

/** The text of the `## [version]` section of `changelog`, without its heading. */
function notesFor(version, changelog) {
  const heading = `## [${version}]`;
  const start = changelog.indexOf(heading);
  if (start < 0) return "";
  const body = changelog.slice(changelog.indexOf("\n", start) + 1);
  const end = body.search(/^## \[|^\[[^\]]+\]: /m);
  return (end < 0 ? body : body.slice(0, end)).trim();
}

const [version, url, signatureFile, changelogFile] = process.argv.slice(2);
if (!version || !url || !signatureFile || !changelogFile) {
  console.error("usage: latest-json.mjs <version> <archive url> <archive .sig file> <CHANGELOG.md>");
  process.exit(1);
}
const notes = notesFor(version, readFileSync(changelogFile, "utf8"));
if (!notes) console.error(`latest-json: CHANGELOG.md has no section for ${version}; the notes are empty`);
const feed = {
  version,
  notes,
  pub_date: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
  platforms: {
    "darwin-aarch64": { url, signature: readFileSync(signatureFile, "utf8").trim() },
  },
};
console.log(JSON.stringify(feed, null, 2));
