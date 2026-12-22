#!/bin/zsh
# Publishes or removes the Windows update test, away from the live feed (docs/RELEASING.md,
# "Testing a Windows update"):
#   zsh scripts/update-test.sh url             prints the test feed's link, for update_test_feed
#   zsh scripts/update-test.sh publish <run id>
#   zsh scripts/update-test.sh remove
# publish takes the update test installer and its .sig from the Windows build run <run id>
# (build B: started with update_test_feed and update_test_version), uploads the installer to
# the pre-release `update-test` of the website's repository, replacing the one it held, and
# pushes the test feed offering it as public/updates/test/latest.json of the website. Then it
# waits until the feed answers. It refuses an installer not signed for a test version (such as
# 0.4.3-test.1), so a release's never lands there. remove deletes the feed and the pre-release.
# The live feed is never touched.
set -e
root=${0:A:h:h}
app_repo=${LECTERN_APP_REPO:-Lectern-HQ/lectern}
versions=$root/scripts/release-version.mjs
# The artifact windows-build.yml keeps for an update test build, and the installer in it.
artifact=lectern-windows-update-test
installer=Lectern_windows_setup.exe
# The website's pre-release holding the test installer, and the test feed's file in the website.
tag=update-test
feed_path=public/updates/test/latest.json
usage="usage: zsh scripts/update-test.sh url | publish <run id> | remove"

fail() { print -u2 "update-test: $1"; exit 1; }

source $root/scripts/website.sh

# The test feed's link: test/latest.json next to the live feed the app reads.
test_feed_url() {
  node -p "new URL('test/latest.json', require('$root/app/src-tauri/tauri.conf.json').plugins.updater.endpoints[0]).href"
}

# Commits the website's test feed as it stands with the message $1 and pushes it.
push_feed() {
  git -C $site_dir add -A ${feed_path:h}
  git -C $site_dir commit -q -m $1
  git -C $site_dir push -q
}

# Uploads the installer $1 to the pre-release, making it first if it is missing.
upload() {
  if ! gh release view $tag -R $site_repo >/dev/null 2>&1; then
    gh release create $tag -R $site_repo --prerelease --title "Update test" \
      --notes "A test build for checking that Lectern updates itself on Windows. Not a release."
  fi
  gh release upload $tag -R $site_repo --clobber $1
}

# Publishes the test installer of run $1 and the test feed offering it.
publish() {
  check_site
  local download=$(mktemp -d) feed url=https://github.com/$site_repo/releases/download/$tag/$installer
  gh run download $1 -R $app_repo -n $artifact -D $download ||
    fail "run $1 has no $artifact: start build B with update_test_feed and update_test_version"
  [[ -f $download/$installer && -f $download/$installer.sig ]] || fail "run $1 has no $installer with its .sig"
  feed=$(node $versions test-feed $url $download/$installer.sig) || exit 1
  upload $download/$installer
  curl -sfIL -o /dev/null $url || fail "the installer is not at $url"
  mkdir -p $site_dir/${feed_path:h}
  print -r -- $feed >$site_dir/$feed_path
  push_feed "chore: publish the Windows update test feed"
  rm -rf $download
  wait_live $(test_feed_url) $(node -p "JSON.parse(process.argv[1]).version" $feed)
}

# Removes the test feed from the website and the pre-release with its tag, each if it is there.
remove() {
  check_site
  if [[ -e $site_dir/$feed_path ]]; then
    rm -rf $site_dir/${feed_path:h}
    push_feed "chore: remove the Windows update test feed"
  fi
  if gh release view $tag -R $site_repo >/dev/null 2>&1; then
    gh release delete $tag -R $site_repo --cleanup-tag --yes
  fi
  print "The update test is removed."
}

case "$1 $#" in
  "url 1") test_feed_url ;;
  "publish 2") publish $2 ;;
  "remove 1") remove ;;
  *) fail $usage ;;
esac
