// Tests for scripts/update-test.sh, run by scripts/check.sh with `node --test`. Each test runs
// a copy of the script in a sandbox: a small checkout of the app, a website checkout with a
// local bare repository as its origin, and stand-ins on PATH for gh and curl that log each
// call and never reach a network. The fake gh's run holds an installer signed for FAKE_SIGNED
// (0.4.3-test.1 by default); the fake curl answers with the website's test feed.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";

/** The scripts under test, copied into each sandbox. */
const SCRIPTS = ["update-test.sh", "release-common.sh", "website.sh", "release-version.mjs"].map((name) => join(import.meta.dirname, name));
/** The live feed in the sandbox's tauri.conf.json, and the test feed next to it. */
const LIVE = "https://example.invalid/updates/latest.json";
const TEST_FEED = "https://example.invalid/updates/test/latest.json";
/** Where the test installer is uploaded. */
const INSTALLER_URL = "https://github.com/Lectern-HQ/Lectern_web/releases/download/update-test/Lectern_windows_setup.exe";
/** The test feed's file in the website. */
const FEED_PATH = "public/updates/test/latest.json";
/** Who makes the sandbox's commits. */
const IDENTITY = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.invalid" };
/** This process's environment without git's GIT_* variables, which a pre-push hook sets. */
const CLEAN_ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));

/** The fake gh and curl: logs the call, then answers as the test needs. */
const FAKE = `#!/bin/sh
name=$(basename "$0")
echo "$name $*" >> "$FAKE_DIR/calls"
case "$name $1 $2" in
  "gh run download")
    while [ $# -gt 0 ]; do [ "$1" = -D ] && dir="$2"; shift; done
    echo "installer" > "$dir/Lectern_windows_setup.exe"
    printf 'untrusted comment: x\\nRUQ=\\ntrusted comment: timestamp:1\\tfile:Lectern_windows_setup.exe\\tversion:%s\\nAA==\\n' "\${FAKE_SIGNED:-0.4.3-test.1}" | base64 > "$dir/Lectern_windows_setup.exe.sig" ;;
  "gh release view") exit "\${FAKE_RELEASE:-1}" ;;
  "gh release"*) ;;
  curl*) case "$*" in *-sfIL*) ;; *) cat "$FAKE_DIR/site/${FEED_PATH}" ;; esac ;;
  *) exit 1 ;;
esac
`;

/** The sandboxes made by the current test, removed after it. */
let sandboxes = [];

afterEach(() => {
  sandboxes.forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  sandboxes = [];
});

/** Runs git with `args` in `cwd`; returns its trimmed stdout, or throws with its stderr. */
function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...CLEAN_ENV, ...IDENTITY } });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

/** Writes each of `files` (path to text) under `dir`. */
function writeFiles(dir, files) {
  Object.entries(files).forEach(([path, text]) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  });
}

/** A sandbox with the app's checkout, the website's checkout on main and the fakes; returns its folder. */
function sandbox() {
  const dir = mkdtempSync(join(tmpdir(), "update-test-"));
  sandboxes = [...sandboxes, dir];
  writeFiles(join(dir, "app"), { "app/src-tauri/tauri.conf.json": JSON.stringify({ version: "0.4.2", plugins: { updater: { endpoints: [LIVE] } } }) });
  SCRIPTS.forEach((script) => {
    mkdirSync(join(dir, "app/scripts"), { recursive: true });
    copyFileSync(script, join(dir, "app/scripts", script.split("/").pop()));
  });
  git(tmpdir(), "init", "-q", "--bare", "-b", "main", join(dir, "site.git"));
  git(tmpdir(), "clone", "-q", join(dir, "site.git"), join(dir, "site"));
  writeFiles(join(dir, "site"), { "public/updates/latest.json": "{}\n" });
  git(join(dir, "site"), "add", "-A");
  git(join(dir, "site"), "commit", "-q", "-m", "start");
  git(join(dir, "site"), "push", "-q", "origin", "main");
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin/fake"), FAKE, { mode: 0o755 });
  ["gh", "curl"].forEach((name) => symlinkSync(join(dir, "bin/fake"), join(dir, "bin", name)));
  return dir;
}

/** Runs the sandbox's update-test.sh with `args` and `env`; returns its status, output and the fakes' calls. */
function run(dir, args, env = {}) {
  const result = spawnSync("zsh", [join(dir, "app/scripts/update-test.sh"), ...args], {
    encoding: "utf8",
    env: { ...CLEAN_ENV, ...IDENTITY, PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE_DIR: dir, LECTERN_SITE_DIR: join(dir, "site"), ...env },
  });
  const calls = existsSync(join(dir, "calls")) ? readFileSync(join(dir, "calls"), "utf8") : "";
  return { ...result, calls };
}

/** The file `path` on the website origin's main, or undefined if it has none. */
function atOrigin(dir, path) {
  const result = spawnSync("git", ["show", `main:${path}`], { cwd: join(dir, "site.git"), encoding: "utf8", env: CLEAN_ENV });
  return result.status === 0 ? result.stdout : undefined;
}

test("url prints the test feed next to the live one, and a wrong command prints the usage", () => {
  const dir = sandbox();
  assert.equal(run(dir, ["url"]).stdout, `${TEST_FEED}\n`);
  for (const args of [[], ["publish"], ["remove", "x"], ["ship"]]) {
    const result = run(dir, args);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /usage: zsh scripts\/update-test\.sh url \| publish <run id> \| remove/);
  }
});

test("publish uploads the run's installer to the pre-release and pushes a test feed offering it", () => {
  const dir = sandbox();
  const result = run(dir, ["publish", "42"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.calls, /^gh run download 42 -R Lectern-HQ\/lectern -n lectern-windows-update-test -D \S+\n/);
  assert.match(result.calls, /\ngh release create update-test -R Lectern-HQ\/Lectern_web --prerelease /);
  assert.match(result.calls, /\ngh release upload update-test -R Lectern-HQ\/Lectern_web --clobber \S+\/Lectern_windows_setup\.exe\n/);
  const feed = JSON.parse(atOrigin(dir, FEED_PATH));
  assert.equal(feed.version, "0.4.3-test.1");
  assert.equal(feed.platforms["windows-x86_64"].url, INSTALLER_URL);
  assert.equal(atOrigin(dir, "public/updates/latest.json"), "{}\n", "the live feed is untouched");
  assert.match(result.stdout, /The feed names 0\.4\.3-test\.1: https:\/\/example\.invalid\/updates\/test\/latest\.json\n$/);
});

test("publish keeps an existing pre-release and refuses an installer signed for a release", () => {
  const dir = sandbox();
  assert.equal(run(dir, ["publish", "42"], { FAKE_RELEASE: "0" }).calls.includes("gh release create"), false);
  rmSync(join(dir, "calls"));
  const refused = run(dir, ["publish", "43"], { FAKE_SIGNED: "0.4.2" });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /signed for 0\.4\.2, not a test version/);
  assert.doesNotMatch(refused.calls, /gh release/);
});

test("remove deletes the test feed and the pre-release, and does nothing more once they are gone", () => {
  const dir = sandbox();
  assert.equal(run(dir, ["publish", "42"]).status, 0);
  rmSync(join(dir, "calls"));
  const removed = run(dir, ["remove"], { FAKE_RELEASE: "0" });
  assert.equal(removed.status, 0, removed.stderr);
  assert.equal(atOrigin(dir, FEED_PATH), undefined);
  assert.match(removed.calls, /gh release delete update-test -R Lectern-HQ\/Lectern_web --cleanup-tag --yes\n$/);
  rmSync(join(dir, "calls"));
  const again = run(dir, ["remove"]);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.calls, `gh release view update-test -R Lectern-HQ/Lectern_web\n`);
});
