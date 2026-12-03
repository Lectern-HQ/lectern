#!/bin/zsh
# Makes the universal macOS DMG of the commit checked out, then checks it as a tester's Mac
# would. The app is built on GitHub (.github/workflows/macos-universal.yml, unsigned): the
# script takes it from the successful run of exactly this commit, starting one if there is
# none, then signs it here with the Developer ID, puts it in the run's DMG, and has Apple
# notarize the DMG. No password is typed or kept in the environment: notarization uses the
# Keychain profile made once with
#   xcrun notarytool store-credentials lectern-notary --apple-id <Apple ID> --team-id <TEAMID>
# The signing identity is the one Developer ID Application certificate in the keychain, or
# LECTERN_SIGN_IDENTITY. With --no-build, only the DMG already made is notarized and checked.
# When the update key exists (~/.tauri/lectern-updater.key, or LECTERN_UPDATE_KEY), the script
# also packs and signs the update archive and writes latest.json in bundle/updates. The key's
# password is read from the login Keychain item lectern-updater-key, or asked once if it is not
# there. Only the signing step gets the key or its password. scripts/publish-update.sh then
# publishes them.
set -e
root=${0:A:h:h}
profile=${LECTERN_NOTARY_PROFILE:-lectern-notary}
bundle=$root/app/src-tauri/target/release/bundle
update_key=${LECTERN_UPDATE_KEY:-$HOME/.tauri/lectern-updater.key}
site_repo=${LECTERN_SITE_REPO:-Lectern-HQ/Lectern_web}
app_repo=${LECTERN_APP_REPO:-Lectern-HQ/lectern}
tauri=$root/app/node_modules/.bin/tauri
# The workflow that builds the universal app, and the name of the artifact it keeps.
workflow=macos-universal.yml
artifact=lectern-macos-universal
# The app as signed here, and the DMG made of it (no version in its name: the version is in
# the release's tag and link).
app=$bundle/macos/Lectern.app
dmg=$bundle/dmg/Lectern_mac_universal.dmg
# How long to wait for a run started here to show up: tries, seconds apart.
run_tries=60
run_seconds=5
# Removed from the environment of npm and of the signing of the app: no step but the update's
# signing may see the update key, nor Apple's credentials.
build_hidden=(APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH
  TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PATH TAURI_SIGNING_PRIVATE_KEY_PASSWORD
  TAURI_PRIVATE_KEY TAURI_PRIVATE_KEY_PATH TAURI_PRIVATE_KEY_PASSWORD)
hide=()
for name in $build_hidden; do hide+=(-u $name); done

fail() { print -u2 "release: $1"; exit 1; }

# The Developer ID Application identity: LECTERN_SIGN_IDENTITY, or the only one installed.
identity() {
  if [[ -n $LECTERN_SIGN_IDENTITY ]]; then print -r -- $LECTERN_SIGN_IDENTITY; return; fi
  local found=(${(f)"$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: .*\)"/\1/p')"})
  (( ${#found} == 1 )) || fail "found ${#found} Developer ID Application certificates; set LECTERN_SIGN_IDENTITY"
  print -r -- $found[1]
}

# The team id at the end of identity $1, as in "Developer ID Application: <Name> (ABCDE12345)".
# The build reads the same identity, and the app installs only updates signed by this team.
team_of() {
  [[ $1 =~ '\(([A-Z0-9]{10})\)$' ]] ||
    fail "the signing identity must end with its team id, as in \"Developer ID Application: <Name> (<TEAMID>)\": $1"
  print -r -- $match[1]
}

# The code requirement the app checks an update against (developer_id in
# app/src-tauri/src/system/signature.rs): Lectern, signed with a Developer ID of team $1.
requirement() {
  local id=$(node -p "require('$root/app/src-tauri/tauri.conf.json').identifier")
  print -r -- "identifier \"$id\" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = \"$1\""
}

# The id of the newest successful run of the workflow for commit $1, or nothing.
successful_run() {
  gh run list -R $app_repo --workflow $workflow --commit $1 --status success --limit 1 \
    --json databaseId --jq '.[0].databaseId // ""'
}

# The id of the newest run of the workflow started by hand for commit $1, or 0.
newest_run() {
  gh run list -R $app_repo --workflow $workflow --commit $1 --event workflow_dispatch --limit 1 \
    --json databaseId --jq '.[0].databaseId // 0'
}

# Starts the workflow on branch $2 for identity $3 and waits until its run for commit $1 ends,
# which sets run_id. Fails if the run does not start or fails.
start_run() {
  local before=$(newest_run $1)
  gh workflow run $workflow -R $app_repo --ref $2 -f identity=$3
  repeat $run_tries; do
    run_id=$(newest_run $1)
    (( run_id != before )) && break
    sleep $run_seconds
  done
  (( run_id != before )) || fail "no run of $workflow started for $1"
  print "Building on GitHub: https://github.com/$app_repo/actions/runs/$run_id"
  gh run watch $run_id -R $app_repo --exit-status >/dev/null ||
    fail "run $run_id failed: gh run view $run_id -R $app_repo --log-failed"
}

# Takes the app and its DMG from the workflow's successful run for the commit checked out,
# starting one for identity $1 if there is none, into bundle/macos and bundle/dmg/unsigned.dmg.
# Refuses a run of another commit, and an app not built with identity $1 (it would refuse
# every update: system/signature.rs).
fetch_app() {
  [[ -z $(git -C $root status --porcelain) ]] || fail "$root has changes not committed"
  local commit=$(git -C $root rev-parse HEAD) branch=$(git -C $root branch --show-current)
  [[ -n $branch ]] || fail "$root is on no branch: switch to the branch to release"
  run_id=$(successful_run $commit)
  [[ -n $run_id ]] || start_run $commit $branch $1
  local built=$(gh run view $run_id -R $app_repo --json headSha --jq .headSha)
  [[ $built == $commit ]] || fail "run $run_id built $built, not $commit"
  local download=$(mktemp -d)
  gh run download $run_id -R $app_repo -n $artifact -D $download
  rm -rf $bundle/macos $bundle/dmg && mkdir -p $bundle/macos $bundle/dmg
  ditto -x -k $download/Lectern.app.zip $bundle/macos
  mv $download/Lectern_mac_universal.dmg $bundle/dmg/unsigned.dmg
  rm -rf $download
  local program=$app/Contents/MacOS/$(plutil -extract CFBundleExecutable raw $app/Contents/Info.plist)
  grep -q -a -F -- $1 $program || fail "run $run_id built the app without the identity $1: start a new run:
  gh workflow run $workflow -R $app_repo --ref $branch -f identity=\"$1\""
}

# Signs the app taken from the run, every program in it, with identity $1 and the hardened
# runtime, as Tauri signs the app it builds (app/sidecars/build.mjs sign). The extended
# attributes a download may add are removed first: codesign refuses a bundle with them.
sign_app() {
  xattr -cr $app
  env $hide LECTERN_SIGN_IDENTITY=$1 node $root/app/sidecars/build.mjs sign $app
}

# Makes the DMG from the run's (Tauri's volume icon and Applications link) with the signed app
# in place of the one inside: a sparse copy, so the signed app fits, then compressed as Tauri
# compresses it.
make_dmg() {
  local work=$(mktemp -d) mount=$(mktemp -d) unsigned=$bundle/dmg/unsigned.dmg
  hdiutil convert -quiet $unsigned -format UDSP -o $work/dmg.sparseimage
  hdiutil resize -quiet -size 4g $work/dmg.sparseimage
  hdiutil attach -quiet -nobrowse -mountpoint $mount $work/dmg.sparseimage
  { rm -rf $mount/Lectern.app && ditto $app $mount/Lectern.app } always { hdiutil detach -quiet $mount }
  hdiutil convert -quiet $work/dmg.sparseimage -format UDZO -imagekey zlib-level=9 -o $dmg
  rm -rf $work $unsigned
}

# Takes the app built on GitHub for the commit checked out and makes the DMG with it signed
# by identity $1, after installing the locked npm dependencies (Tauri's signer is one).
build() {
  (cd $root/app && env $hide npm ci)
  fetch_app $1
  sign_app $1
  make_dmg
}

# Reads the update key's password into update_password, a shell variable that is not exported,
# so no build step sees it, and sets `signing`. Does nothing without the key.
read_update_key() {
  [[ -f $update_key ]] || { print "No update key at $update_key: no update archive."; return }
  update_password=$(security find-generic-password -s lectern-updater-key -w 2>/dev/null) ||
    { read -s "update_password?Update key password: "; print }
  signing=1
}

# Packs the app just signed into bundle/macos/Lectern.app.tar.gz and signs it for version $1,
# which writes Lectern.app.tar.gz.sig. Only this step is given the key (by its path) and its
# password. The archive holds Lectern.app at its top, as the updater expects, with no extended
# attributes and no AppleDouble files (COPYFILE_DISABLE), which would break the app's signature
# once unpacked: the same content as the archive `tauri build` makes with the key.
sign_update() {
  local archive=$bundle/macos/Lectern.app.tar.gz
  rm -f $archive $archive.sig
  COPYFILE_DISABLE=1 tar --no-xattrs -czf $archive -C $bundle/macos Lectern.app
  env -u TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD=$update_password \
    $tauri signer sign --private-key-path $update_key --app-version $1 $archive ||
    fail "could not sign the update archive: check the update key's password"
}

# Copies the update archive to bundle/updates as version $1, writes latest.json for the
# feed with the SHA-256 of the DMG $3, and checks the app in the archive as the Mac that
# installs the update will. $2 is the signing identity. Run after notarize, as stapling
# changes the DMG.
make_feed() {
  local archive=$bundle/macos/Lectern.app.tar.gz out=$bundle/updates
  [[ -f $archive.sig ]] || fail "the update archive in $bundle/macos has no signature"
  local name=Lectern_mac_universal.app.tar.gz
  local url=https://github.com/$site_repo/releases/download/v$1/$name
  mkdir -p $out && cp $archive $out/$name
  # Written beside latest.json and moved over it once complete, so a failed run never
  # leaves an empty or partial feed.
  node $root/scripts/latest-json.mjs $1 $url $archive.sig $root/CHANGELOG.md $3 >$out/latest.json.new
  mv $out/latest.json.new $out/latest.json
  local unpacked=$(mktemp -d)
  tar -xzf $out/$name -C $unpacked
  check_app $unpacked/Lectern.app $2
  print "To publish the update: zsh scripts/publish-update.sh $1"
}

# Signs the DMG, has Apple notarize it (the app inside too) and staples the ticket to it.
notarize() {
  codesign --force --sign $2 --timestamp $1
  xcrun notarytool submit $1 --keychain-profile $profile --wait --timeout 1h \
    | tee /dev/stderr | grep -q "status: Accepted" || fail "Apple did not accept $1: run
  xcrun notarytool log <submission id> --keychain-profile $profile"
  xcrun stapler staple $1
}

# Checks what a tester's Mac checks: the stapled DMG, then the app and each bundled tool in
# it, signed with the Developer ID and the hardened runtime.
check() {
  xcrun stapler validate $1
  spctl -a -vv -t open --context context:primary-signature $1
  local mount=$(mktemp -d)
  hdiutil attach -nobrowse -readonly -mountpoint $mount $1 >/dev/null
  { check_app $mount/Lectern.app $2 } always { hdiutil detach -quiet $mount }
}

# Fails if program $1 has library validation off: no program in the app may load
# libraries not signed by Apple or by the app's team.
check_library_validation() {
  local entitlements=$(codesign -d --entitlements - --xml $1 2>/dev/null)
  [[ $entitlements != *disable-library-validation* ]] || fail "${1:t} has library validation off"
}

# Every program in the app at $1, one per line: the app's and each single-file tool's, then
# each program and library anywhere in Contents/Resources (a tool shipped as a folder, such
# as yt-dlp) and Contents/Frameworks.
programs() {
  print -rl -- $1/Contents/MacOS/*
  local file
  for file in $1/Contents/{Resources,Frameworks}/**/*(.DN); do
    [[ $(file -b $file) == Mach-O* ]] && print -r -- $file
  done
  return 0
}

# A link in yt-dlp's folder that build.mjs puts back (tools.json `links`): if it is a plain
# file, the links did not survive packing and the framework's signature no longer holds.
python_link=Resources/yt-dlp/_internal/Python

# Checks the app at $1 and each program in it against identity $2.
check_app() {
  codesign --verify --deep --strict $1
  codesign --verify --deep --strict -R="$(requirement $(team_of $2))" $1 ||
    fail "$1 does not meet the requirement the app checks updates against"
  spctl -a -vv -t exec $1
  [[ -L $1/Contents/$python_link ]] || fail "$python_link is not a link: the folder's links were lost"
  for program in ${(f)"$(programs $1)"}; do
    local info=$(codesign -dv --verbose=2 $program 2>&1) name=${program#$1/Contents/}
    codesign --verify --strict $program || fail "$name: its signature does not hold"
    [[ $info == *"Authority=$2"* ]] || fail "$name is not signed with $2"
    [[ $info == *"(runtime)"* ]] || fail "$name lacks the hardened runtime"
    [[ $info == *"Timestamp="* ]] || fail "$name has no secure timestamp"
    check_library_validation $program
    print "$name: signed, hardened runtime"
  done
}

who=$(identity)
team_of $who >/dev/null
# The version, from the one place the app's bundle takes it from.
version=$(node -p "require('$root/app/src-tauri/tauri.conf.json').version")
[[ $1 == --no-build ]] || { read_update_key; build $who }
[[ -f $dmg ]] || fail "$dmg is missing: run without --no-build"
# Only the app this run signed is signed as an update, before the wait for Apple, so a wrong
# password shows at once. With --no-build, the app may be of another version: no update.
if [[ -n $signing ]]; then sign_update $version; fi
notarize $dmg $who
check $dmg $who
if [[ -n $signing ]]; then make_feed $version $who $dmg; fi
print "Ready to publish: $dmg"
