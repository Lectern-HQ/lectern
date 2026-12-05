#!/bin/zsh
# Publishes the update scripts/release.sh prepare made for one version (the Mac files from
# scripts/release-macos.sh, the Windows installer from the Windows build):
#   zsh scripts/publish-update.sh <version>
# First a release v<version> of the website's repository (LECTERN_SITE_REPO) with the update
# archive, the DMG and the Windows installer, the changelog's section as notes. Then
# latest.json goes into the website's folder (LECTERN_SITE_DIR) as public/updates/latest.json,
# committed with copies of CHANGELOG.md, app/shared/plans.json (without its payment links) and
# app/shared/languages.json once the site builds with them, and pushed to main, which deploys
# the site.
# Last, it waits until the feed the app reads names the version. The release comes first
# because latest.json links to the archive in it.
set -e
root=${0:A:h:h}
bundle=$root/app/src-tauri/target/release/bundle
site_repo=${LECTERN_SITE_REPO:-Lectern-HQ/Lectern_web}
site_dir=${LECTERN_SITE_DIR:-$root/../Lectern_web}
# The website's files this script writes, relative to site_dir.
site_files=(public/updates/latest.json src/content/CHANGELOG.md src/content/app-plans.json
  src/content/app-languages.json)
feed_url=$(node -p "require('$root/app/src-tauri/tauri.conf.json').plugins.updater.endpoints[0]")
# GitHub Pages deploys in a minute or two and caches for ten.
wait_tries=60
wait_seconds=15

fail() { print -u2 "publish: $1"; exit 1; }

# Prints the SHA-256 of the file $1, in lower-case hex.
sha256_of() { print -r -- ${${(z)"$(shasum -a 256 $1)"}[1]}; }

# Checks that the files of version $1 are built, that latest.json names it, the DMG's link
# and the Windows installer with its signature, and that the DMG's SHA-256 in latest.json is
# that of the DMG to upload.
check_built() {
  for file in $archive $feed $dmg $exe $exe.sig; do
    [[ -f $file ]] || fail "$file is missing: run scripts/release.sh prepare $1 first"
  done
  node $root/scripts/release-version.mjs windows $feed $1 $exe.sig >/dev/null ||
    fail "$feed does not offer ${exe:t}: run scripts/release.sh prepare $1 again"
  [[ $(node -p "require('$feed').version") == $1 ]] || fail "$feed is for another version"
  [[ -n $(feed_field dmg_url) ]] || fail "$feed has no dmg_url: run scripts/release-macos.sh again"
  local want=$(feed_field dmg_sha256)
  local got=$(sha256_of $dmg)
  [[ $want == $got ]] || fail "$feed gives the DMG's SHA-256 as ${want:-nothing}, but $dmg has $got:
  run scripts/release-macos.sh again"
}

# Prints the field $1 of latest.json's darwin-aarch64 platform, or nothing if it has none.
feed_field() {
  node -p "require('$feed').platforms?.['darwin-aarch64']?.$1 ?? ''" 2>/dev/null
}

# Checks that the archive, the DMG and the Windows installer answer at the links latest.json
# gives. A release kept from an earlier run without the installer stops here.
check_links() {
  curl -sfIL -o /dev/null "$(feed_field url)" || fail "the archive is not at the link latest.json gives"
  curl -sfIL -o /dev/null "$(feed_field dmg_url)" || fail "the DMG is not at the link latest.json gives"
  local windows_url=$(node $root/scripts/release-version.mjs windows $feed $version $exe.sig)
  curl -sfIL -o /dev/null "$windows_url" || fail "${exe:t} is not at the link latest.json gives:
  gh release upload v$version -R $site_repo $exe"
}

# Checks that the website's folder is clean and on main, then brings it up to date.
check_site() {
  [[ -d $site_dir/.git ]] || fail "no website at $site_dir; set LECTERN_SITE_DIR"
  [[ -z $(git -C $site_dir status --porcelain) ]] || fail "$site_dir has changes not committed"
  [[ $(git -C $site_dir branch --show-current) == main ]] || fail "$site_dir is not on main"
  git -C $site_dir pull --ff-only -q
}

# Prints the SHA-256 of the DMG in release v$1: GitHub's digest of the asset, or, when it
# gives none, the SHA-256 of a download of it. Prints nothing if the release has no such DMG.
release_dmg_sha256() {
  local name=${dmg:t}
  local digest=$(gh release view v$1 -R $site_repo --json assets \
    --jq ".assets[] | select(.name == \"$name\") | .digest // \"\"")
  if [[ $digest == sha256:* ]]; then print -r -- ${digest#sha256:}; return; fi
  local folder=$(mktemp -d)
  if gh release download v$1 -R $site_repo --pattern $name --dir $folder 2>/dev/null; then
    sha256_of $folder/$name
  fi
  rm -f $folder/$name && rmdir $folder
}

# Makes the release v$1 with the archive, the DMG and the Windows installer, unless an
# earlier run made it. A release already made is kept only if its DMG is the one built here.
release() {
  if gh release view v$1 -R $site_repo >/dev/null 2>&1; then
    local published=$(release_dmg_sha256 $1)
    [[ $published == $(sha256_of $dmg) ]] || fail "release v$1 already exists, but its ${dmg:t}
  (SHA-256 ${published:-not found}) is not $dmg: delete the release or upload this DMG to it"
    print "Release v$1 already exists, with this DMG: kept as it is."
    return
  fi
  local notes=$(mktemp)
  node -p "require('$feed').notes" >$notes
  gh release create v$1 -R $site_repo --title "Lectern $1" --notes-file $notes $archive $dmg $exe
  rm $notes
}

# Puts each of site_files back as it is in the website's last commit, or removes it if
# that commit does not have it.
restore_site() {
  for file in $site_files; do
    if git -C $site_dir cat-file -e HEAD:$file 2>/dev/null; then
      git -C $site_dir checkout -q HEAD -- $file
    else
      rm -f $site_dir/$file
    fi
  done
}

# Builds the website with the files just copied in (its locked dependencies first), so a
# feed its build rejects never reaches main. If either step fails, site_files are put back
# and the script stops before committing.
build_site() {
  (cd $site_dir && npm ci --silent) ||
    { restore_site; fail "npm ci failed in $site_dir: nothing was committed or pushed"; }
  (cd $site_dir && npm run build) ||
    { restore_site; fail "the website does not build with this latest.json: nothing was committed or pushed"; }
}

# Commits latest.json, the changelog, the plans and the languages for version $1 to the
# website, once it builds with them, and pushes them. The site shows its copies (the
# /changelog page, the prices, the plans' notes, the languages), as its build cannot read
# this repo. The plans go without their payment links: the site keeps its own.
publish_feed() {
  local target=$site_dir/public/updates/latest.json
  mkdir -p ${target:h}
  cp $feed $target
  cp $root/CHANGELOG.md $site_dir/src/content/CHANGELOG.md
  node $root/scripts/site-plans.mjs $root/app/shared/plans.json >$site_dir/src/content/app-plans.json &&
    cp $root/app/shared/languages.json $site_dir/src/content/app-languages.json ||
    { restore_site; fail "could not copy the plans and the languages into $site_dir: nothing was committed or pushed"; }
  build_site
  git -C $site_dir add $site_files
  git -C $site_dir commit -q -m "chore: publish the update to Lectern $1"
  git -C $site_dir push -q
}

# Waits until the feed names version $1. The query only skips GitHub's cache for this check.
wait_live() {
  for try in {1..$wait_tries}; do
    if curl -sf "$feed_url?check=$try$RANDOM" | grep -q "\"version\": \"$1\""; then
      print "The feed names $1: $feed_url"
      return
    fi
    sleep $wait_seconds
  done
  fail "the feed does not name $1 yet; look at the website's deploy on GitHub"
}

version=$1
[[ -n $version ]] || fail "usage: publish-update.sh <version>"
archive=$bundle/updates/Lectern_mac_universal.app.tar.gz
feed=$bundle/updates/latest.json
dmg=$bundle/dmg/Lectern_mac_universal.dmg
exe=$bundle/updates/Lectern_windows_setup.exe
check_built $version
check_site
release $version
check_links
publish_feed $version
wait_live $version
