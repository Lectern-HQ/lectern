#!/bin/zsh
# Builds, signs and notarizes the macOS DMG in one step, then checks it as a tester's Mac
# would. No password is typed or kept in the environment: notarization uses the Keychain
# profile made once with
#   xcrun notarytool store-credentials lectern-notary --apple-id <Apple ID> --team-id <TEAMID>
# The signing identity is the one Developer ID Application certificate in the keychain, or
# LECTERN_SIGN_IDENTITY. With --no-build, only the DMG already built is notarized and checked.
# When the update key exists (~/.tauri/lectern-updater.key, or LECTERN_UPDATE_KEY), the script
# also packs and signs the update archive and writes latest.json in bundle/updates. The key's
# password is read from the login Keychain item lectern-updater-key, or asked once if it is not
# there. The build never sees the key or its password: only the signing step gets them.
# scripts/publish-update.sh then publishes them.
set -e
root=${0:A:h:h}
profile=${LECTERN_NOTARY_PROFILE:-lectern-notary}
bundle=$root/app/src-tauri/target/release/bundle
update_key=${LECTERN_UPDATE_KEY:-$HOME/.tauri/lectern-updater.key}
site_repo=${LECTERN_SITE_REPO:-Lectern-HQ/Lectern_web}
tauri=$root/app/node_modules/.bin/tauri
# Removed from the build's environment: Tauri notarizes when Apple's credentials are set (the
# DMG is notarized below instead, app included), and no build step may see the update key.
build_hidden=(APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID APPLE_API_KEY APPLE_API_ISSUER APPLE_API_KEY_PATH
  TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PATH TAURI_SIGNING_PRIVATE_KEY_PASSWORD
  TAURI_PRIVATE_KEY TAURI_PRIVATE_KEY_PATH TAURI_PRIVATE_KEY_PASSWORD)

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

# Installs the locked dependencies, then builds the tools and the app (cargo --locked), signed
# with identity $1, all without the variables in build_hidden.
build() {
  cd $root/app
  local hide=()
  for name in $build_hidden; do hide+=(-u $name); done
  env $hide npm ci
  env $hide LECTERN_SIGN_IDENTITY=$1 npm run dmg
}

# Reads the update key's password into update_password, a shell variable that is not exported,
# so no build step sees it, and sets `signing`. Does nothing without the key.
read_update_key() {
  [[ -f $update_key ]] || { print "No update key at $update_key: no update archive."; return }
  update_password=$(security find-generic-password -s lectern-updater-key -w 2>/dev/null) ||
    { read -s "update_password?Update key password: "; print }
  signing=1
}

# Packs the app just built into bundle/macos/Lectern.app.tar.gz and signs it for version $1,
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
  local name=Lectern_$1_aarch64.app.tar.gz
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
[[ $1 == --no-build ]] || { read_update_key; build $who }
dmgs=($bundle/dmg/Lectern_*_aarch64.dmg(N))
(( ${#dmgs} == 1 )) || fail "expected one DMG in $bundle/dmg, found ${#dmgs}"
dmg_name=${dmgs[1]:t}
version=${${dmg_name#Lectern_}%_aarch64.dmg}
# Only the app this run built is signed as an update, before the wait for Apple, so a wrong
# password shows at once. With --no-build, the app may be of another version: no update.
if [[ -n $signing ]]; then sign_update $version; fi
notarize $dmgs[1] $who
check $dmgs[1] $who
if [[ -n $signing ]]; then make_feed $version $who $dmgs[1]; fi
print "Ready to publish: $dmgs[1]"
