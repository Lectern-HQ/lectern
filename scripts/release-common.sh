# What the release scripts share: where things are and how they stop. release.sh,
# release-macos.sh, publish-update.sh and update-test.sh set `fail_prefix`, the word their
# error messages start with, then source this file.

# Taken from this file's own path, so a script runs from any folder.
root=${0:A:h:h}
app_repo=${LECTERN_APP_REPO:-Lectern-HQ/lectern}
site_repo=${LECTERN_SITE_REPO:-Lectern-HQ/Lectern_web}
tauri_conf=$root/app/src-tauri/tauri.conf.json
# The files of a release (no version in their names: the version is in the release's tag
# and link). The update archive, the feed and the Windows installer are what gets published.
bundle=$root/app/src-tauri/target/release/bundle
dmg=$bundle/dmg/Lectern_mac_universal.dmg
update_archive=$bundle/updates/Lectern_mac_universal.app.tar.gz
feed=$bundle/updates/latest.json
exe=$bundle/updates/Lectern_windows_setup.exe

# Prints $1 as the reason the script stops, and stops it.
fail() { print -u2 "$fail_prefix: $1"; exit 1; }

# Prints the SHA-256 of the file $1, in lower-case hex.
sha256_of() { print -r -- ${${(z)"$(shasum -a 256 $1)"}[1]}; }
