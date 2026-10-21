#!/bin/zsh
# Builds, signs and notarizes the macOS DMG in one step, then checks it as a tester's Mac
# would. No password is typed or kept in the environment: notarization uses the Keychain
# profile made once with
#   xcrun notarytool store-credentials lectern-notary --apple-id <Apple ID> --team-id <TEAMID>
# The signing identity is the one Developer ID Application certificate in the keychain, or
# LECTERN_SIGN_IDENTITY. With --no-build, only the DMG already built is notarized and checked.
# When the update key exists (~/.tauri/lectern-updater.key, or LECTERN_UPDATE_KEY), the build
# also makes the signed update archive and latest.json in bundle/updates. The key's password
# is read from the login Keychain item lectern-updater-key, or asked once if it is not there. scripts/publish-update.sh then publishes them.
set -e
root=${0:A:h:h}
profile=${LECTERN_NOTARY_PROFILE:-lectern-notary}
bundle=$root/app/src-tauri/target/release/bundle
update_key=${LECTERN_UPDATE_KEY:-$HOME/.tauri/lectern-updater.key}
site_repo=${LECTERN_SITE_REPO:-Lectern-HQ/Lectern_web}

fail() { print -u2 "release: $1"; exit 1; }

# The Developer ID Application identity: LECTERN_SIGN_IDENTITY, or the only one installed.
identity() {
  if [[ -n $LECTERN_SIGN_IDENTITY ]]; then print -r -- $LECTERN_SIGN_IDENTITY; return; fi
  local found=(${(f)"$(security find-identity -v -p codesigning | sed -n 's/.*"\(Developer ID Application: .*\)"/\1/p')"})
  (( ${#found} == 1 )) || fail "found ${#found} Developer ID Application certificates; set LECTERN_SIGN_IDENTITY"
  print -r -- $found[1]
}

# Builds the tools and the app, signed. Tauri notarizes only when Apple credentials are in
# the environment, so they are removed: the DMG is notarized below instead, app included.
build() {
  cd $root/app
  env -u APPLE_ID -u APPLE_PASSWORD -u APPLE_TEAM_ID -u APPLE_API_KEY -u APPLE_API_ISSUER \
    -u APPLE_API_KEY_PATH LECTERN_SIGN_IDENTITY=$1 npm run dmg
}

# Puts the update key and its password in the environment, for the build to sign the
# update archive with, and sets `signing`. Does nothing without the key.
use_update_key() {
  [[ -f $update_key ]] || { print "No update key at $update_key: no update archive."; return }
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD=$(security find-generic-password -s lectern-updater-key -w 2>/dev/null) ||
    { read -s "TAURI_SIGNING_PRIVATE_KEY_PASSWORD?Update key password: "; print }
  export TAURI_SIGNING_PRIVATE_KEY=$(<$update_key) TAURI_SIGNING_PRIVATE_KEY_PASSWORD
  signing=1
}

# Copies the update archive to bundle/updates as version $1, writes latest.json for the
# feed, and checks the app in the archive as the Mac that installs the update will. $2 is the
# signing identity.
make_feed() {
  local archive=$bundle/macos/Lectern.app.tar.gz out=$bundle/updates
  [[ -f $archive.sig ]] || fail "the update archive in $bundle/macos has no signature"
  local name=Lectern_$1_aarch64.app.tar.gz
  local url=https://github.com/$site_repo/releases/download/v$1/$name
  mkdir -p $out && cp $archive $out/$name
  node $root/scripts/latest-json.mjs $1 $url $archive.sig $root/CHANGELOG.md >$out/latest.json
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

# Checks the app at $1 and each program in it against identity $2.
check_app() {
  codesign --verify --deep --strict $1
  spctl -a -vv -t exec $1
  for program in $1/Contents/MacOS/*; do
    local info=$(codesign -dv --verbose=2 $program 2>&1)
    [[ $info == *"Authority=$2"* ]] || fail "${program:t} is not signed with $2"
    [[ $info == *"(runtime)"* ]] || fail "${program:t} lacks the hardened runtime"
    print "${program:t}: signed, hardened runtime"
  done
}

who=$(identity)
[[ $1 == --no-build ]] || { use_update_key; build $who }
dmgs=($bundle/dmg/Lectern_*_aarch64.dmg(N))
(( ${#dmgs} == 1 )) || fail "expected one DMG in $bundle/dmg, found ${#dmgs}"
notarize $dmgs[1] $who
check $dmgs[1] $who
# Only an archive this build signed: one left from an earlier build may be of another version.
dmg_name=${dmgs[1]:t}
[[ -n $signing ]] && make_feed ${${dmg_name#Lectern_}%_aarch64.dmg} $who
print "Ready to publish: $dmgs[1]"
