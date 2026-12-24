// Tests for scripts/release.sh, run by scripts/check.sh with `node --test`. Each test runs a
// copy of the script in a sandbox: a small checkout with a local bare repository as its
// origin, and stand-ins on PATH for gh, curl, cargo, npm and npx that log each call and never
// reach a network. The sandbox's release-macos.sh, publish-update.sh and check.sh are
// stand-ins too. The fake gh "merges" a pull request by moving the bare repository's branch,
// and its Windows build run (id 5, or 7 once started) holds an installer signed for
// FAKE_SIGNED (0.4.2 by default). The successful runs it lists are FAKE_RUNS (JSON), filtered
// with the script's own --jq query by jq.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";

/** The scripts under test, copied into each sandbox. */
const SCRIPTS = ["release.sh", "release-common.sh", "release-version.mjs", "github-run.sh"].map((name) => join(import.meta.dirname, name));
/** The feed's address in the sandbox's tauri.conf.json; the fake curl answers for it. */
const FEED_URL = "https://example.invalid/updates/latest.json";
/** The commands the fake on PATH stands in for. */
const FAKED = ["gh", "curl", "cargo", "npm", "npx"];
/** Who makes the sandbox's commits. */
const IDENTITY = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.invalid" };

/**
 * This process's environment without git's GIT_* variables. A pre-push hook runs these tests
 * with GIT_DIR set to the real repository: inherited, it would point every git command of the
 * sandbox, pushes and tags included, at the real repository and its origin.
 */
const CLEAN_ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));

/** The fake gh, curl, cargo, npm and npx: logs the call, then answers as the test needs. */
const FAKE = `#!/bin/sh
name=$(basename "$0")
echo "$name $*" >> "$FAKE_DIR/calls"
case "$name $1 $2" in
  "gh auth status") exit "\${FAKE_GH_AUTH:-0}" ;;
  "gh pr list") ;;
  "gh pr create")
    while [ $# -gt 0 ]; do
      case "$1" in --head) echo "$2" > "$FAKE_DIR/head" ;; --body-file) cp "$2" "$FAKE_DIR/body" ;; esac
      shift
    done
    echo "https://github.com/Lectern-HQ/lectern/pull/1" ;;
  "gh pr merge")
    case "$*" in
      *--squash*) [ -n "$FAKE_NO_MERGE" ] || git -C "$FAKE_DIR/origin.git" update-ref refs/heads/dev "refs/heads/$(cat "$FAKE_DIR/head")" ;;
      *--merge*) git -C "$FAKE_DIR/origin.git" update-ref refs/heads/main refs/heads/dev ;;
    esac ;;
  "gh run list")
    case "$*" in
      *"--status success"*)
        while [ $# -gt 0 ]; do [ "$1" = --jq ] && query="$2"; shift; done
        runs=\${FAKE_RUNS:-'[{"databaseId": 5, "displayTitle": "Windows build"}]'}
        echo "$runs" | jq -r "$query" ;;
      *) if grep -q "^gh workflow run" "$FAKE_DIR/calls"; then echo 7; else echo 0; fi ;;
    esac ;;
  "gh run download")
    while [ $# -gt 0 ]; do [ "$1" = -D ] && dir="$2"; shift; done
    echo "installer" > "$dir/Lectern_windows_setup.exe"
    [ -n "$FAKE_NO_SIG" ] || printf 'untrusted comment: x\\nRUQ=\\ntrusted comment: timestamp:1\\tfile:Lectern_windows_setup.exe\\tversion:%s\\nAA==\\n' "\${FAKE_SIGNED:-0.4.2}" | base64 > "$dir/Lectern_windows_setup.exe.sig" ;;
  "gh workflow run"|"gh run watch") ;;
  curl*) case "$*" in *http_code*) printf '%s' "\${FAKE_HTTP:-200}" ;; *) cat "$FAKE_DIR/feed.json" ;; esac ;;
  "cargo check"*|"npm ci"*|"npm test"*|"npx wrangler"*) ;;
  *) exit 1 ;;
esac
`;

/** The stand-in for scripts/release-macos.sh: writes a DMG and a latest.json naming it. */
const FAKE_BUILD = `#!/bin/zsh
root=\${0:A:h:h}
bundle=$root/app/src-tauri/target/release/bundle
version=$(node -p "require('$root/app/package.json').version")
dmg=$bundle/dmg/Lectern_mac_universal.dmg
mkdir -p $bundle/dmg $bundle/updates
print "disk image $version" >$dmg
sha=\${\${(z)"$(shasum -a 256 $dmg)"}[1]}
platform="{\\"url\\": \\"https://example.invalid/$version.app.tar.gz\\", \\"dmg_sha256\\": \\"$sha\\", \\"dmg_url\\": \\"https://example.invalid/$version.dmg\\"}"
print "{\\"version\\": \\"$version\\", \\"platforms\\": {\\"darwin-aarch64\\": $platform, \\"darwin-x86_64\\": $platform}}" >$bundle/updates/latest.json
print "release-macos.sh" >>$FAKE_DIR/calls
`;

/** The feed and the Windows installer prepare leaves in the sandbox's checkout. */
const BUILT_FEED = "app/src-tauri/target/release/bundle/updates/latest.json";
const BUILT_EXE = "app/src-tauri/target/release/bundle/updates/Lectern_windows_setup.exe";

/** A changelog at 0.4.1 whose [Unreleased] section holds `unreleased`. */
function changelogWith(unreleased) {
  const base = "https://github.com/Lectern-HQ/lectern/compare";
  return `# Changelog\n\n## [Unreleased]\n${unreleased}\n## [0.4.1] - 2026-11-08\n\n- Old.\n\n[Unreleased]: ${base}/v0.4.1...HEAD\n[0.4.1]: ${base}/v0.4.0...v0.4.1\n`;
}

/** The sandbox checkout's files, at version 0.4.1, besides the scripts under test. */
function checkoutFiles(changelog) {
  return {
    ".gitignore": "app/src-tauri/target/\n",
    "CHANGELOG.md": changelog,
    "app/package.json": `{\n  "name": "lectern-app",\n  "version": "0.4.1"\n}\n`,
    "app/package-lock.json": `{\n  "name": "lectern-app",\n  "version": "0.4.1",\n  "packages": {\n    "": {\n      "version": "0.4.1"\n    }\n  }\n}\n`,
    "app/src-tauri/tauri.conf.json": `{\n  "version": "0.4.1",\n  "plugins": { "updater": { "endpoints": ["${FEED_URL}"] } }\n}\n`,
    "app/src-tauri/Cargo.toml": `[package]\nname = "lectern"\nversion = "0.4.1"\n`,
    "app/src-tauri/Cargo.lock": "# a stand-in\n",
    "scripts/check.sh": `print "All checks passed."\n`,
    "scripts/release-macos.sh": FAKE_BUILD,
    "scripts/publish-update.sh": `print "publish-update.sh $1" >>$FAKE_DIR/calls\n`,
  };
}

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

/** A checkout at `dir` of a new bare repository `origin`, holding `files` on main and dev. */
function repository(dir, origin, files) {
  git(tmpdir(), "init", "-q", "--bare", "-b", "main", origin);
  git(tmpdir(), "clone", "-q", origin, dir);
  // Stops before any commit if git would work on another repository than the sandbox's.
  assert.equal(realpathSync(git(dir, "rev-parse", "--show-toplevel")), realpathSync(dir));
  writeFiles(dir, files);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "start");
  git(dir, "push", "-q", "origin", "main", "main:dev");
}

/** A sandbox whose checkout's changelog is `changelog`; returns its folders. */
function sandbox(changelog = changelogWith("\n- New.\n")) {
  const dir = mkdtempSync(join(tmpdir(), "release-sh-"));
  sandboxes = [...sandboxes, dir];
  const box = { dir, checkout: join(dir, "lectern"), bin: join(dir, "bin"), tmp: join(dir, "tmp") };
  repository(box.checkout, join(dir, "origin.git"), checkoutFiles(changelog));
  SCRIPTS.forEach((script) => copyFileSync(script, join(box.checkout, "scripts", script.split("/").pop())));
  git(box.checkout, "add", "-A");
  git(box.checkout, "commit", "-q", "-m", "scripts");
  git(box.checkout, "push", "-q", "origin", "main", "main:dev");
  mkdirSync(box.bin);
  mkdirSync(box.tmp);
  writeFileSync(join(box.bin, "fake"), FAKE, { mode: 0o755 });
  FAKED.forEach((name) => symlinkSync(join(box.bin, "fake"), join(box.bin, name)));
  return box;
}

/** Runs the sandbox's release.sh with `args` and `env`; returns its status, output and the fakes' calls. */
function release(box, args, env = {}) {
  const result = spawnSync("zsh", [join(box.checkout, "scripts", "release.sh"), ...args], {
    encoding: "utf8",
    env: { ...CLEAN_ENV, ...IDENTITY, PATH: `${box.bin}:${process.env.PATH}`, TMPDIR: box.tmp, FAKE_DIR: box.dir, LECTERN_SERVICE_DIR: join(box.dir, "none"), ...env },
  });
  const calls = existsSync(join(box.dir, "calls")) ? readFileSync(join(box.dir, "calls"), "utf8") : "";
  return { ...result, calls };
}

/** Asserts that `result` failed with stderr matching `message`. */
function assertRefused(result, message) {
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, message);
}

/** The value of the file `path` of the bare origin's `ref`. */
const atOrigin = (box, ref, path) => git(join(box.dir, "origin.git"), "show", `${ref}:${path}`);

test("--help prints the usage", () => {
  const result = release(sandbox(), ["--help"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^usage: zsh scripts\/release\.sh prepare X\.Y\.Z \[--no-service\]\n\s+zsh scripts\/release\.sh publish X\.Y\.Z\n/);
});

test("refuses a missing or unknown command and a version that is not X.Y.Z", () => {
  const box = sandbox();
  assertRefused(release(box, []), /usage: zsh scripts\/release\.sh/);
  assertRefused(release(box, ["ship", "0.4.2"]), /usage: zsh scripts\/release\.sh/);
  assertRefused(release(box, ["prepare", "0.4"]), /0\.4 is not a version X\.Y\.Z/);
  assertRefused(release(box, ["publish", "0.4.2", "--no-service"]), /--no-service is only for prepare/);
});

test("prepare refuses a version older than dev's", () => {
  assertRefused(release(sandbox(), ["prepare", "0.4.0"]), /0\.4\.0 is older than the current version 0\.4\.1/);
});

test("prepare refuses a checkout with changes, gh logged out, and an empty [Unreleased]", () => {
  const box = sandbox();
  writeFileSync(join(box.checkout, "notes.txt"), "draft\n");
  assertRefused(release(box, ["prepare", "0.4.2"]), /has changes not committed/);
  rmSync(join(box.checkout, "notes.txt"));
  assertRefused(release(box, ["prepare", "0.4.2"], { FAKE_GH_AUTH: "1" }), /gh is not logged in/);
  const empty = release(sandbox(changelogWith("\n")), ["prepare", "0.4.2"]);
  assertRefused(empty, /\[Unreleased\] section is empty on dev/);
  assert.doesNotMatch(empty.calls, /gh pr|cargo|npm/);
});

test("prepare merges the version and the release, tags main, builds and makes a tester's copy", () => {
  const box = sandbox();
  const result = release(box, ["prepare", "0.4.2"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(atOrigin(box, "dev", "app/src-tauri/Cargo.toml"), /version = "0\.4\.2"/);
  assert.match(atOrigin(box, "main", "CHANGELOG.md"), /## \[0\.4\.2\] - \d{4}-\d{2}-\d{2}\n\n- New\./);
  assert.equal(git(join(box.dir, "origin.git"), "log", "-1", "--format=%s", "version-0.4.2"), "chore(app): set the version to 0.4.2");
  assert.equal(git(join(box.dir, "origin.git"), "rev-parse", "v0.4.2"), git(join(box.dir, "origin.git"), "rev-parse", "main"));
  assert.match(result.calls, /gh pr create -R Lectern-HQ\/lectern --base dev --head version-0\.4\.2 --title chore\(app\): set the version to 0\.4\.2/);
  assert.match(result.calls, /gh pr merge \S+ -R Lectern-HQ\/lectern --squash\n/);
  assert.match(result.calls, /gh pr create -R Lectern-HQ\/lectern --base main --head dev --title release: v0\.4\.2/);
  assert.match(result.calls, /gh pr merge \S+ -R Lectern-HQ\/lectern --merge\n/);
  assert.equal(readFileSync(join(box.dir, "body"), "utf8"), "Releases Lectern 0.4.2.\n\n- New.\n");
  assert.match(result.calls, /cargo check -q\nnpm ci\n/);
  const main = git(join(box.dir, "origin.git"), "rev-parse", "main");
  assert.match(result.calls, new RegExp(`release-macos\\.sh\ngh run list -R Lectern-HQ/lectern --workflow windows-build\\.yml --commit ${main} --status success .*\ngh run download 5 -R Lectern-HQ/lectern -n lectern-windows-installer -D \\S+\n$`));
  const feed = JSON.parse(readFileSync(join(box.checkout, BUILT_FEED), "utf8"));
  assert.equal(feed.platforms["windows-x86_64"].url, "https://example.invalid/Lectern_windows_setup.exe");
  assert.equal(feed.platforms["windows-x86_64"].signature, readFileSync(join(box.checkout, `${BUILT_EXE}.sig`), "utf8").trim());
  assert.ok(feed.platforms["darwin-aarch64"].dmg_url, "the Mac entries are kept");
  assert.match(result.stdout, /Windows installer: \S+\/Lectern_windows_setup\.exe\n/);
  assert.match(result.stdout, /Skipped: no licence service at/);
  assert.equal(git(box.checkout, "worktree", "list").split("\n").length, 1);
  const copy = /Copy, flagged as downloaded: (.+)\n/.exec(result.stdout)[1];
  assert.match(spawnSync("xattr", ["-p", "com.apple.quarantine", copy], { encoding: "utf8" }).stdout, /^0081;[0-9a-f]+;Safari;\n$/);
  assert.match(result.stdout, /SHA-256: [0-9a-f]{64}\n/);
  assert.match(result.stdout, /zsh scripts\/release\.sh publish 0\.4\.2\n$/);
});

test("prepare run again skips each step already done", () => {
  const box = sandbox();
  assert.equal(release(box, ["prepare", "0.4.2"]).status, 0);
  rmSync(join(box.dir, "calls"));
  const again = release(box, ["prepare", "0.4.2"]);
  assert.equal(again.status, 0, again.stderr);
  for (const done of ["dev is already at 0.4.2: skipped.", "main is already at 0.4.2: skipped.", "v0.4.2 is already on origin: skipped.", "Lectern_mac_universal.dmg and its feed are built: skipped.", "Lectern_windows_setup.exe and its feed entry are built: skipped."]) {
    assert.ok(again.stdout.includes(done), done);
  }
  assert.equal(again.calls, "gh auth status\n");
});

test("prepare starts the Windows build when main's commit has none, and waits for it", () => {
  const box = sandbox();
  const result = release(box, ["prepare", "0.4.2"], { FAKE_RUNS: "[]" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.calls, /\ngh workflow run windows-build\.yml -R Lectern-HQ\/lectern --ref main\n/);
  assert.match(result.calls, /\ngh run watch 7 -R Lectern-HQ\/lectern --exit-status\ngh run download 7 /);
});

test("prepare takes the newest release build of the commit, passing over bench and update test runs", () => {
  const runs = [
    { databaseId: 9, displayTitle: "Windows update test build 0.4.3-test.1" },
    { databaseId: 8, displayTitle: "Windows bench" },
    { databaseId: 6, displayTitle: "Windows build" },
    { databaseId: 5, displayTitle: "Windows build" },
  ];
  const result = release(sandbox(), ["prepare", "0.4.2"], { FAKE_RUNS: JSON.stringify(runs) });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.calls, /\ngh run download 6 -R Lectern-HQ\/lectern -n lectern-windows-installer /);
  assert.doesNotMatch(result.calls, /gh workflow run/);
  const testsOnly = release(sandbox(), ["prepare", "0.4.2"], { FAKE_RUNS: JSON.stringify(runs.slice(0, 2)) });
  assert.equal(testsOnly.status, 0, testsOnly.stderr);
  assert.match(testsOnly.calls, /\ngh workflow run windows-build\.yml -R Lectern-HQ\/lectern --ref main\n/);
});

test("prepare refuses a Windows run without the signed installer, or signed for another version", () => {
  const box = sandbox();
  assertRefused(release(box, ["prepare", "0.4.2"], { FAKE_NO_SIG: "1" }), /run 5 has no Lectern_windows_setup\.exe with its \.sig, though it is the newest successful run named "Windows build" for \w+; start a release build:\n  gh workflow run windows-build\.yml/);
  assertRefused(release(box, ["prepare", "0.4.2"], { FAKE_SIGNED: "0.4.1" }), /the Windows installer is signed for 0\.4\.1, not 0\.4\.2/);
  const feed = JSON.parse(readFileSync(join(box.checkout, BUILT_FEED), "utf8"));
  assert.equal(feed.platforms["windows-x86_64"], undefined, "a refused installer is not added to the feed");
  assert.equal(release(box, ["prepare", "0.4.2"]).status, 0);
});

test("prepare stops when the version pull request did not reach dev, and goes on from its branch", () => {
  const box = sandbox();
  const stuck = release(box, ["prepare", "0.4.2"], { FAKE_NO_MERGE: "1" });
  assertRefused(stuck, /dev is not at 0\.4\.2: was the version pull request merged\?/);
  assert.doesNotMatch(stuck.calls, /release: v0\.4\.2/);
  rmSync(join(box.dir, "calls"));
  const again = release(box, ["prepare", "0.4.2"]);
  assert.equal(again.status, 0, again.stderr);
  assert.doesNotMatch(again.calls, /cargo|npm/);
  assert.match(again.calls, /--head version-0\.4\.2/);
});

test("prepare tests and deploys the licence service and checks it refuses an owner route", () => {
  const box = sandbox();
  const service = join(box.dir, "service");
  repository(service, join(box.dir, "service.git"), { "package.json": "{}\n" });
  const deployed = release(box, ["prepare", "0.4.2"], { LECTERN_SERVICE_DIR: service, FAKE_HTTP: "401" });
  assert.equal(deployed.status, 0, deployed.stderr);
  assert.match(deployed.calls, /npm ci\nnpm test\nnpx wrangler deploy\ncurl -s -o \/dev\/null -w %\{http_code\} -X POST https:\/\/licence\.lecternstudy\.com\/admin\/overview\n/);
  assertRefused(release(box, ["prepare", "0.4.2"], { LECTERN_SERVICE_DIR: service, FAKE_HTTP: "200" }), /answered 200 without a token, not 401/);
  const skipped = release(box, ["prepare", "0.4.2", "--no-service"], { LECTERN_SERVICE_DIR: service });
  assert.match(skipped.stdout, /Skipped: --no-service was given\./);
  writeFileSync(join(service, "draft.txt"), "x\n");
  assertRefused(release(box, ["prepare", "0.4.2"], { LECTERN_SERVICE_DIR: service }), /service has changes not committed/);
});

test("publish refuses a version not tagged or not built", () => {
  const box = sandbox();
  assertRefused(release(box, ["publish", "0.4.2"]), /v0\.4\.2 is not on origin: run zsh scripts\/release\.sh prepare 0\.4\.2 first/);
  git(box.checkout, "tag", "v0.4.2");
  git(box.checkout, "push", "-q", "origin", "v0.4.2");
  assertRefused(release(box, ["publish", "0.4.2"]), /Lectern_mac_universal\.dmg is missing/);
  writeFiles(box.checkout, { "app/src-tauri/target/release/bundle/dmg/Lectern_mac_universal.dmg": "disk image\n" });
  assertRefused(release(box, ["publish", "0.4.2"]), /Lectern_windows_setup\.exe is missing/);
});

test("publish runs publish-update.sh, then checks the live feed names this DMG and installer and both answer", () => {
  const box = sandbox();
  assert.equal(release(box, ["prepare", "0.4.2"]).status, 0);
  const built = join(box.checkout, BUILT_FEED);
  copyFileSync(built, join(box.dir, "feed.json"));
  const result = release(box, ["publish", "0.4.2"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.calls, /publish-update\.sh 0\.4\.2\ncurl -sf https:\/\/example\.invalid\/updates\/latest\.json\?check=\d+\ncurl -s -o \/dev\/null -IL -w %\{http_code\} https:\/\/example\.invalid\/0\.4\.2\.dmg\ncurl -s -o \/dev\/null -IL -w %\{http_code\} https:\/\/example\.invalid\/Lectern_windows_setup\.exe\n$/);
  assert.match(result.stdout, /Lectern 0\.4\.2 is published\.\nFeed: https:\/\/example\.invalid\/updates\/latest\.json\nDMG: https:\/\/example\.invalid\/0\.4\.2\.dmg\nSHA-256: [0-9a-f]{64}\nWindows: https:\/\/example\.invalid\/Lectern_windows_setup\.exe\n$/);
  assertRefused(release(box, ["publish", "0.4.2"], { FAKE_HTTP: "404" }), /answered 404, not 200/);
  writeFileSync(join(box.dir, "feed.json"), readFileSync(built, "utf8").replace(/"dmg_sha256": "\w+"/, `"dmg_sha256": "${"0".repeat(64)}"`));
  assertRefused(release(box, ["publish", "0.4.2"]), /does not announce this DMG/);
  const macOnly = JSON.parse(readFileSync(built, "utf8"));
  delete macOnly.platforms["windows-x86_64"];
  writeFileSync(join(box.dir, "feed.json"), JSON.stringify(macOnly));
  assertRefused(release(box, ["publish", "0.4.2"]), /does not announce this Windows installer/);
});
