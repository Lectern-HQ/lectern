#!/bin/zsh
# Publishes a version of the app in two commands, with the tester's check between them:
#   zsh scripts/release.sh prepare X.Y.Z [--no-service]
#   zsh scripts/release.sh publish X.Y.Z
# prepare sets the version and releases the changelog in a pull request into dev (made in a
# temporary worktree and checked with scripts/check.sh), merges dev into main, tags it,
# deploys the licence service (../licence-worker, or LECTERN_SERVICE_DIR), makes the DMG with
# scripts/release-macos.sh (the universal app built on GitHub for main's commit, signed and
# notarized here), takes the Windows installer and its update signature from the Windows build
# of the same commit, adds it to latest.json, and puts a copy of the DMG, flagged as downloaded,
# in a temporary folder.
# publish runs scripts/publish-update.sh, which checks that the website (../Lectern_web, or
# LECTERN_SITE_DIR) is clean and on main and pulls it before it changes anything, then checks
# the live feed. Run again after a failure, each step already done is skipped. The steps are
# those of docs/RELEASING.md; the file edits are in scripts/release-version.mjs.
set -e
root=${0:A:h:h}
bundle=$root/app/src-tauri/target/release/bundle
app_repo=${LECTERN_APP_REPO:-Lectern-HQ/lectern}
service_dir=${LECTERN_SERVICE_DIR:-$root/../licence-worker}
service_url=https://licence.lecternstudy.com
versions=$root/scripts/release-version.mjs
# The workflow that builds the Windows installer and signs it for updates, and its artifact.
windows_workflow=windows-build.yml
windows_artifact=lectern-windows-installer
# The name windows-build.yml gives a release build's run (its run-name), not a bench or update test run.
windows_run_name="Windows build"
# The main checkout's build folder, shared by the checks in the temporary worktree.
target=$root/app/src-tauri/target
# The files the version pull request changes, relative to the checkout.
version_files=(app/package.json app/package-lock.json app/src-tauri/tauri.conf.json
  app/src-tauri/Cargo.toml app/src-tauri/Cargo.lock CHANGELOG.md)
usage="usage: zsh scripts/release.sh prepare X.Y.Z [--no-service]
       zsh scripts/release.sh publish X.Y.Z

prepare  sets the version in a pull request into dev, merges dev into main, tags vX.Y.Z,
         deploys the licence service (not with --no-service), builds the DMG, takes the
         Windows installer from GitHub and makes a copy of the DMG to open as a tester would.
publish  publishes the DMG, the Windows installer and the update with scripts/publish-update.sh
         (which checks and pulls the website first), then checks the live feed.
Run again after a failure, each command skips the steps already done."

# Prints $1 as the reason the script stops, and stops it.
fail() { print -u2 "release: $1"; exit 1; }

source $root/scripts/github-run.sh

# Prints the step about to run.
step() { print "\n==> $1"; }

# Prints the SHA-256 of the file $1, in lower-case hex.
sha256_of() { print -r -- ${${(z)"$(shasum -a 256 $1)"}[1]}; }

# Prints the file $1 as it is on origin/dev.
on_dev() { git -C $root show origin/dev:$1; }

# Prints the app's version at the revision $1 of the main checkout.
version_at() {
  git -C $root show ${1}:app/package.json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).version'
}

# Whether origin has the tag v$1.
has_tag() { [[ -n $(git -C $root ls-remote --tags origin refs/tags/v$1) ]]; }

# Refuses to start unless version $1 can be released: newer than dev's, a clean main
# checkout, gh logged in and changes in CHANGELOG.md's [Unreleased]. A version dev already
# has (an earlier run merged its pull request) needs its own changelog section instead, and
# sets `bumped`.
check_ready() {
  [[ -z $(git -C $root status --porcelain) ]] || fail "$root has changes not committed"
  gh auth status >/dev/null 2>&1 || fail "gh is not logged in: run gh auth login"
  git -C $root fetch -q origin
  local current state
  current=$(version_at origin/dev) || fail "could not read the version on origin/dev"
  state=$(node $versions compare $1 $current) || exit 1
  if [[ $state == same ]]; then
    bumped=1
    [[ -n $(node $versions notes $1 =(on_dev CHANGELOG.md)) ]] ||
      fail "dev is at $1 but its CHANGELOG.md has no section for it"
  else
    [[ -n $(node $versions notes Unreleased =(on_dev CHANGELOG.md)) ]] ||
      fail "CHANGELOG.md's [Unreleased] section is empty on dev: nothing to release"
  fi
}

# Sets version $1 in the worktree $2 and checks it: Cargo.lock follows with cargo check,
# then scripts/check.sh must pass. The checks share the main checkout's build folder, so
# they reuse its compiled dependencies.
bump_and_check() {
  local log=$(mktemp)
  node $versions bump $2 $1 $(date +%F)
  (cd $2/app/src-tauri && CARGO_TARGET_DIR=$target cargo check -q)
  (cd $2/app && npm ci)
  CARGO_TARGET_DIR=$target zsh $2/scripts/check.sh | tee $log
  [[ $(tail -1 $log) == "All checks passed." ]] || fail "scripts/check.sh did not pass with $1: nothing was pushed"
  rm $log
}

# Makes the commit that sets version $1 in a temporary worktree from origin/dev, checks it
# and pushes it as the branch $2. The worktree is removed at the end, also on failure.
push_version() {
  local tree=$(mktemp -d)/lectern
  trap "git -C $root worktree remove --force $tree 2>/dev/null; rmdir ${tree:h}" EXIT
  git -C $root worktree add -q --detach $tree origin/dev
  bump_and_check $1 $tree
  git -C $tree add $version_files
  git -C $tree commit -q -m "chore(app): set the version to $1"
  # The pre-push hook runs scripts/check.sh again: in the same build folder, it compiles nothing anew.
  CARGO_TARGET_DIR=$target git -C $tree push -q origin HEAD:refs/heads/$2
}

# Steps 1 to 3: squash-merges the pull request that sets version $1 into dev, pushing its branch
# and opening it unless an earlier run did. Skipped once dev has the version.
merge_version() {
  step "Setting the version to $1 in a pull request into dev"
  if [[ -n $bumped ]]; then print "dev is already at $1: skipped."; return; fi
  local branch=version-$1 pr
  if [[ -z $(git -C $root ls-remote --heads origin refs/heads/$branch) ]]; then
    push_version $1 $branch
  fi
  pr=$(gh pr list -R $app_repo --head $branch --base dev --state open --json url --jq '.[0].url // ""')
  if [[ -z $pr ]]; then
    pr=$(gh pr create -R $app_repo --base dev --head $branch --title "chore(app): set the version to $1" \
      --body "Sets the version to $1 and releases its section of CHANGELOG.md.")
  fi
  gh pr merge $pr -R $app_repo --squash
}

# Step 4: merges dev into main with a merge commit, in the pull request "release: v$1"
# whose body is the version's section of CHANGELOG.md; opens it unless an earlier run did.
# Skipped once main has the version.
merge_release() {
  step "Merging dev into main in the pull request release: v$1"
  git -C $root fetch -q origin
  if [[ $(version_at origin/main) == $1 ]]; then print "main is already at $1: skipped."; return; fi
  [[ $(version_at origin/dev) == $1 ]] || fail "dev is not at $1: was the version pull request merged?"
  local body=$(mktemp) pr
  { print "Releases Lectern $1.\n"; node $versions notes $1 =(on_dev CHANGELOG.md) } >$body
  pr=$(gh pr list -R $app_repo --head dev --base main --state open --json url --jq '.[0].url // ""')
  if [[ -z $pr ]]; then
    pr=$(gh pr create -R $app_repo --base main --head dev --title "release: v$1" --body-file $body)
  else
    gh pr edit $pr -R $app_repo --title "release: v$1" --body-file $body
  fi
  gh pr merge $pr -R $app_repo --merge
  rm $body
}

# Step 5: brings the main checkout to main, then tags its last commit, the release's merge
# commit, as v$1 and pushes the tag. Skipped once origin has the tag.
tag_main() {
  step "Tagging v$1 on main"
  git -C $root switch -q main
  git -C $root pull -q --ff-only
  [[ $(version_at HEAD) == $1 ]] || fail "main is at $(version_at HEAD), not $1: was the release pull request merged?"
  if has_tag $1; then print "v$1 is already on origin: skipped."; return; fi
  git -C $root rev-parse -q --verify refs/tags/v$1 >/dev/null || git -C $root tag v$1
  git -C $root push -q origin v$1
}

# Step 6: tests and deploys the licence service before the build, so it knows anything the
# new app sells, then checks it answers: an owner route without the owner's token is refused
# (401). Skipped with --no-service or when its folder is missing.
deploy_service() {
  step "Deploying the licence service from $service_dir"
  if [[ -n $no_service ]]; then print "Skipped: --no-service was given."; return; fi
  if [[ ! -d $service_dir/.git ]]; then
    print "Skipped: no licence service at $service_dir (set LECTERN_SERVICE_DIR)."
    return
  fi
  [[ -z $(git -C $service_dir status --porcelain) ]] || fail "$service_dir has changes not committed"
  [[ $(git -C $service_dir branch --show-current) == main ]] || fail "$service_dir is not on main"
  git -C $service_dir pull -q --ff-only
  (cd $service_dir && npm ci && npm test && npx wrangler deploy) || fail "the licence service did not test or deploy"
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST $service_url/admin/overview)
  [[ $code == 401 ]] || fail "$service_url/admin/overview answered $code without a token, not 401"
  print "The licence service answers at $service_url."
}

# Whether the DMG of version $1 is built and checked: latest.json, which
# scripts/release-macos.sh writes last, names the version and the DMG's SHA-256.
built() {
  [[ -f $dmg && -f $feed ]] && node $versions feed $feed $1 $(sha256_of $dmg) >/dev/null 2>&1
}

# Step 7: has GitHub build the universal app of main's commit, then signs, notarizes and checks
# the DMG of version $1 with scripts/release-macos.sh. Skipped once it is built.
build_dmg() {
  step "Building the DMG with scripts/release-macos.sh"
  if built $1; then print "${dmg:t} and its feed are built: skipped."; return; fi
  zsh $root/scripts/release-macos.sh
  built $1 || fail "scripts/release-macos.sh wrote no feed for this DMG: is the update key there?"
}

# Whether the Windows installer of version $1 is taken and in latest.json: the feed offers it
# with the signature taken with it.
windows_built() {
  [[ -f $exe && -f $exe.sig && -f $feed ]] && node $versions windows $feed $1 $exe.sig >/dev/null 2>&1
}

# Step 7, Windows: takes the installer and its update signature from the newest successful
# release build of main's commit (a run named "Windows build": bench and update test runs are
# passed over), the one the DMG is built from, starting one on main if there is none,
# and adds them to latest.json as windows-x86_64, next to the Mac archive. Skipped once the
# feed offers them.
take_windows() {
  step "Taking the Windows installer from $windows_workflow"
  if windows_built $1; then print "${exe:t} and its feed entry are built: skipped."; return; fi
  local commit=$(git -C $root rev-parse HEAD) download=$(mktemp -d)
  run_id=$(successful_run $windows_workflow $commit $windows_run_name)
  [[ -n $run_id ]] || start_run $windows_workflow $commit main
  local again="the newest successful run named \"$windows_run_name\" for $commit; start a release build:
  gh workflow run $windows_workflow -R $app_repo --ref main"
  gh run download $run_id -R $app_repo -n $windows_artifact -D $download ||
    fail "could not download $windows_artifact from run $run_id, $again"
  [[ -f $download/${exe:t} && -f $download/${exe:t}.sig ]] ||
    fail "run $run_id has no ${exe:t} with its .sig, though it is $again"
  mkdir -p ${exe:h}
  mv $download/${exe:t} $download/${exe:t}.sig ${exe:h}/
  rmdir $download
  # Written beside latest.json and moved over it once complete, as release-macos.sh does.
  node $versions add-windows $feed $1 $exe $exe.sig >$feed.new || { rm -f $feed.new; exit 1; }
  mv $feed.new $feed
}

# Step 8, for the tester: copies the DMG to a temporary folder with the quarantine flag a
# download from the browser gets, then prints what to check with it and the publish command.
tester_copy() {
  step "Making a copy of the DMG to open as a tester would"
  local copy=$(mktemp -d)/${dmg:t}
  cp $dmg $copy
  xattr -w com.apple.quarantine "0081;$(printf %x $(date +%s));Safari;" $copy
  print "Copy, flagged as downloaded: $copy
SHA-256: $(sha256_of $dmg)
Windows installer: $exe

With this copy:
  1. Open it, drag Lectern to Applications and open it: no warning.
  2. Check what changed in $1 (CHANGELOG.md).
  3. Transcribe one lecture with the installed app.
On a PC, with the Windows installer (unsigned: More info, then Run anyway):
  4. Install it and open Lectern.
  5. Transcribe one lecture with it.
Then publish:
  zsh scripts/release.sh publish $1"
}

# Fails unless the file $1 (a DMG or an installer) answers 200 at the link $2.
check_answers() {
  local code=$(curl -s -o /dev/null -IL -w '%{http_code}' $2)
  [[ $code == 200 ]] || fail "the $1 at $2 answered $code, not 200"
}

# Checks the feed the app reads: it names version $1, the DMG built here and the Windows
# installer taken, and both answer at their links. The query only skips GitHub's cache for
# this check.
check_live() {
  local feed_url=$(node -p "require('$root/app/src-tauri/tauri.conf.json').plugins.updater.endpoints[0]")
  local live=$(mktemp) url windows_url
  curl -sf "$feed_url?check=$RANDOM$RANDOM" >$live || fail "could not read $feed_url"
  url=$(node $versions feed $live $1 $(sha256_of $dmg)) || fail "$feed_url does not announce this DMG"
  windows_url=$(node $versions windows $live $1 $exe.sig) || fail "$feed_url does not announce this Windows installer"
  rm $live
  check_answers DMG $url
  check_answers "Windows installer" $windows_url
  print "\nLectern $1 is published.
Feed: $feed_url
DMG: $url
SHA-256: $(sha256_of $dmg)
Windows: $windows_url"
}

# Every step of prepare for version $1, in order.
prepare() {
  step "Checking that $1 can be released"
  check_ready $1
  merge_version $1
  merge_release $1
  tag_main $1
  deploy_service
  build_dmg $1
  take_windows $1
  tester_copy $1
}

# Every step of publish for version $1, in order. The website is checked (clean, on main)
# and pulled by scripts/publish-update.sh, before it changes anything.
publish() {
  step "Checking that v$1 is tagged, its DMG built and its Windows installer taken"
  has_tag $1 || fail "v$1 is not on origin: run zsh scripts/release.sh prepare $1 first"
  for file in $dmg $exe $exe.sig; do
    [[ -f $file ]] || fail "$file is missing: run zsh scripts/release.sh prepare $1 first"
  done
  step "Publishing with scripts/publish-update.sh"
  zsh $root/scripts/publish-update.sh $1
  step "Checking the live feed"
  check_live $1
}

args=()
for arg in "$@"; do
  case $arg in
    -h|--help) print -r -- $usage; exit 0 ;;
    --no-service) no_service=1 ;;
    *) args+=($arg) ;;
  esac
done
(( ${#args} == 2 )) || fail $usage
version=$args[2]
node $versions compare $version 0.0.0 >/dev/null || exit 1
dmg=$bundle/dmg/Lectern_mac_universal.dmg
feed=$bundle/updates/latest.json
exe=$bundle/updates/Lectern_windows_setup.exe
case $args[1] in
  prepare) prepare $version ;;
  publish) [[ -z $no_service ]] || fail "--no-service is only for prepare"; publish $version ;;
  *) fail $usage ;;
esac
