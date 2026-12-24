# Releasing the app

How a version of Lectern goes from `dev` to a DMG and a Windows installer people can open. Each release has both, from the same commit.

The macOS app is universal: one app for Apple Silicon and Intel Macs (decision 9), in `Lectern_mac_universal.dmg` and the update archive `Lectern_mac_universal.app.tar.gz`. Neither file name carries the version; it is in the release's tag and link (`releases/download/vX.Y.Z/Lectern_mac_universal.dmg`). The app is built on GitHub, because the Mac that releases has no Rust for Intel, and signed, notarized and packed on that Mac, where the certificate stays.

The Windows app is the NSIS installer `Lectern_windows_setup.exe`, for 64-bit Windows (decision 9), also without the version in its name. It is built and signed for updates on GitHub ([Windows build](#windows-build)), but not signed with Authenticode yet (#59): Windows warns before opening it (More info, then Run anyway). Whether it warns again when the app installs an update is not checked yet.

## Universal build

The **macOS universal build** workflow (`.github/workflows/macos-universal.yml`, started by hand) runs on an Apple Silicon runner with the Rust release and both macOS targets pinned in `rust-toolchain.toml`. It builds the tools with `app/sidecars/build.mjs` (ffmpeg and whisper.cpp once per architecture, joined with `lipo`; yt-dlp's release is already universal) and the app with `tauri build --target universal-apple-darwin`, signed ad hoc only. Then it checks `lipo -archs` of the app's program and of every bundled program and library (each must say `x86_64 arm64`), installs Rosetta, starts each tool as each architecture, and times a short transcription (a sentence made with `say`, the small `ggml-base.en` model) as each; the job's summary shows both. It keeps `Lectern.app.zip` (made with `ditto`, which keeps yt-dlp's links) and the DMG, named `Lectern_mac_universal.dmg`, as the artifact `lectern-macos-universal`.

The input `identity` is the Developer ID Application identity the release will be signed with (not a secret: every signed app shows it). It is built into the app, which then installs only updates of that team (Updates below). `scripts/release-macos.sh` gives it; a run started by hand for a test can leave it empty, and that app refuses updates:

```sh
gh workflow run macos-universal.yml -R Lectern-HQ/lectern --ref <branch> -f identity="Developer ID Application: <Name> (<TEAMID>)"
```

### When GitHub has no free Mac

The job then ends with "The job was not acquired by Runner of type hosted". Register the release manager's Mac as a runner for one job, then run the release script with `LECTERN_MAC_RUNNER=lectern-mac`. One job only: the repository is public, and a runner left registered could be given somebody else's code.

1. Make a folder outside your home folder:

   ```sh
   dir=/Users/Shared/lectern-runner
   mkdir -m 700 $dir && mkdir $dir/home $dir/tmp $dir/app
   ```

2. Download the `actions-runner-osx-arm64` archive from [github.com/actions/runner releases](https://github.com/actions/runner/releases), check that `shasum -a 256 <archive>` gives the SHA-256 on the release page, and unpack it with `tar -xzf <archive> -C $dir/app`.
3. Give the job its own home and Cargo folders, so nothing of yours in them is read or changed and your name is in no path built into the app. Rust's toolchains stay where they are, and Homebrew updates and removes nothing:

   ```sh
   cat >$dir/app/.env <<EOF
   HOME=$dir/home
   CARGO_HOME=$dir/home/.cargo
   RUSTUP_HOME=$(rustup show home)
   HOMEBREW_NO_AUTO_UPDATE=1
   HOMEBREW_NO_INSTALL_UPGRADE=1
   HOMEBREW_NO_INSTALL_CLEANUP=1
   EOF
   ```

4. Register the runner for one job and start it with a clean environment. `PATH` starts with the folder of rustup's `cargo` and `rustc` (`$HOME/.cargo/bin` if rustup was not installed with Homebrew), ahead of any Rust from Homebrew, which cannot build for Intel:

   ```sh
   cd $dir/app
   ./config.sh --unattended --ephemeral --url https://github.com/Lectern-HQ/lectern \
     --token "$(gh api -X POST repos/Lectern-HQ/lectern/actions/runners/registration-token --jq .token)" \
     --name mac-release --labels lectern-mac
   env -i HOME=$dir/home USER=$USER TMPDIR=$dir/tmp LANG=en_US.UTF-8 \
     PATH="$(brew --prefix rustup)/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin" \
     caffeinate -i ./run.sh
   ```

5. In another terminal, run `LECTERN_MAC_RUNNER=lectern-mac zsh scripts/release-macos.sh`.
6. After the job GitHub forgets the runner by itself (`--ephemeral`): delete the folder. If it got no job, stop it and remove it from the repository's runners (Settings, Actions, Runners) first.

The build installs nasm and gnupg with Homebrew, and Apple's Rosetta, if they are missing. These stay on the Mac.

## Windows build

The **Windows build** workflow (`.github/workflows/windows-build.yml`, started by hand: `gh workflow run windows-build.yml -R Lectern-HQ/lectern --ref <branch>`; `release.sh` starts it for a release) runs `app/sidecars/build.mjs` on Windows x64 and builds the unsigned NSIS installer. It builds the same pinned tools as on macOS (`windows` blocks in `app/sidecars/tools.json`): yt-dlp's `yt-dlp_win.zip` folder build from the same signed release, ffmpeg and whisper.cpp from the same commits with MinGW from the runner's MSYS2, linked statically (whisper.cpp with its Vulkan backend for the graphics chip, falling back to the CPU, which needs AVX2; see [decision 13](decisions/0013-gpu-on-windows.md)). The run also transcribes whisper.cpp's sample on the runner, which has no GPU, to show the CPU fallback. Then it signs the installer for the updater, as the Mac archive is signed: `tauri signer sign --app-version <version>` with the version in `app/src-tauri/tauri.conf.json` at that commit, which writes `Lectern_windows_setup.exe.sig`. On Windows the installer is the update itself: the updater runs it. Only that step is given the update key and its password, from the repository's secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (see [What is needed once](#what-is-needed-once)). The first step checks both are set and stops the run at once, printing the commands to set them, if not; so every installer run, a test build too, needs them. A run with `bench` on makes no installer and needs no key. The run keeps two artifacts: the installer, `Lectern_windows_setup.exe` (no version in its name, so a download link can stay the same; the version belongs in the release's tag), with its `.sig`, in `lectern-windows-installer`, and the tools in `windows-tools`. Download an artifact from the run's page, or with `gh run download <run id> -R Lectern-HQ/lectern -n lectern-windows-installer`. Windows warns before opening an unsigned installer: More info, then Run anyway.

## Testing a Windows update

To see on a PC that an installed Lectern finds a newer version, installs it and opens again as it, without touching the live feed: two update test builds from the same commit check a test feed of their own, `https://lecternstudy.com/updates/test/latest.json` (`zsh scripts/update-test.sh url` prints it), next to the live one on the website. Run it before a release whose Windows updating is new or changed.

1. **Two builds**, A at the commit's version and B at a newer test version (`X.Y.Z-<label>`, newer than the commit's X.Y.Z, so it can never pass for a release):

   ```sh
   feed=$(zsh scripts/update-test.sh url)
   gh workflow run windows-build.yml -R Lectern-HQ/lectern --ref <branch> -f update_test_feed=$feed
   gh workflow run windows-build.yml -R Lectern-HQ/lectern --ref <branch> -f update_test_feed=$feed -f update_test_version=0.4.3-test.1
   ```

   The input `update_test_feed` makes the run set the feed (and, with `update_test_version`, the version) in its own copy of `app/src-tauri/tauri.conf.json` before it builds and signs (`node scripts/release-version.mjs test-build`, which refuses the live feed and a version that is not a newer pre-release). The installer is signed with the real update key for its own version, and kept as the artifact `lectern-windows-update-test`, which `release.sh` never takes; the runs are named "Windows update test build". A build without the input is a release build, unchanged.
2. **Publish the test feed** offering B: `zsh scripts/update-test.sh publish <B's run id>`. It uploads B's installer to the website's pre-release `update-test` (not a version's release; GitHub's "latest release" skips pre-releases) and pushes `public/updates/test/latest.json` to the website's `main`, which deploys it, then waits until it answers. It refuses an installer not signed for a test version.
3. **On the PC**: download A (`gh run download <A's run id> -R Lectern-HQ/lectern -n lectern-windows-update-test`), install it, open Lectern, activate a licence, choose an output folder, let the speech model download and transcribe something short. Quit and open Lectern again: it says Lectern 0.4.3-test.1 is available. Press Install and restart. Lectern shows the download, then closes; the installer shows only a progress bar and opens Lectern again, which says it is 0.4.3-test.1 and up to date. The licence, the output folder and the model must still be there (no first-run screens).
4. **Clean up**: `zsh scripts/update-test.sh remove` deletes the test feed and the pre-release. Uninstall the test build on the PC (Settings > Apps) without ticking "Delete the application data", then install the release: a test build only ever checks the test feed.

What the update does on Windows, from the app's settings and the updater: the installer is per user (Tauri's default NSIS `installMode` `currentUser`, in `%LOCALAPPDATA%\Lectern`), so it never asks for an administrator. The updater's `windows.installMode` is not set, so it is `passive`: after checking the signature, the app runs the downloaded installer with `/P /UPDATE /R` (progress bar only, update mode, open the app again) and quits. Update mode never removes app data: settings and the speech models in `%APPDATA%` and `%LOCALAPPDATA%` under `com.lecternstudy.lectern` go only when the user uninstalls and ticks "Delete the application data", and the licence, the Credential Manager credential `com.lecternstudy.lectern/licence`, is never touched by the installer. Whether SmartScreen warns while the installer is unsigned (#59) is one of the things this test shows.

## What is needed once

- An Apple Developer account (Lectern's team), with a **Developer ID Application** certificate in the keychain of the Mac that builds. Its name is the signing identity, for example `Developer ID Application: <Name> (<TEAMID>)`.
- For notarization, a Keychain profile named `lectern-notary`, made once with an app-specific password of the Apple ID (kept in a password manager, never in the repository or the shell history):

  ```sh
  xcrun notarytool store-credentials lectern-notary --apple-id <Apple ID> --team-id <TEAMID>
  ```
- `gh`, logged in to the app's repository: the release starts the universal build and the Windows build and downloads their files.
- The update key (see [Updates](#updates)) as two secrets of the app's repository, for the Windows build. Run these on the Mac that has the key; the first reads the key file, the second asks for its password (the one in the login Keychain item `lectern-updater-key`). Nobody else needs to see either:

  ```sh
  gh secret set TAURI_SIGNING_PRIVATE_KEY -R Lectern-HQ/lectern < ~/.tauri/lectern-updater.key
  gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD -R Lectern-HQ/lectern
  ```

  Set them again only for a new key. GitHub never shows a secret's value, but anyone who can change the repository's workflows can use them, so keep write access to the repository to people trusted with the key.
- For a local test build only (`npm run dmg`): `gnupg`, `cmake`, `nasm` and Xcode's command line tools, for building the bundled tools (`app/sidecars/build.mjs`).

## Steps

Two commands, with the tester's check between them, run in the main checkout (the folder next to `Lectern_web` and `licence-worker`):

```sh
zsh scripts/release.sh prepare X.Y.Z
zsh scripts/release.sh publish X.Y.Z
```

`prepare` refuses to start unless X.Y.Z is a version newer than the one on `dev`, the checkout has no changes, `gh` is logged in and the `[Unreleased]` section of `CHANGELOG.md` on `dev` is not empty. Then it does steps 1 to 7 below, printing each one, and for step 8 makes a copy of the DMG flagged as downloaded and prints its path, its SHA-256, the Windows installer's path, what to check with them and the `publish` command. `publish` requires the tag, the DMG and the Windows installer with its `.sig`, does step 9 and checks the live feed. Run again after a failure, a command skips the steps already done: the version pull request merged (`dev` is at X.Y.Z), the release merged (`main` is at X.Y.Z), the tag on GitHub, the DMG built for X.Y.Z (its `latest.json` names the version and the DMG's SHA-256), the Windows installer taken (`latest.json` offers it with its signature). The file edits of steps 1 and 2 are in `scripts/release-version.mjs`, tested with the rest of the scripts by `scripts/check.sh`.

What the commands do, which is also how to release by hand:

1. **Version.** Choose the number (semantic versioning). Set it in `app/package.json` (and its two lines in `app/package-lock.json`), `app/src-tauri/tauri.conf.json` and `app/src-tauri/Cargo.toml`, then run `cargo check` in `app/src-tauri` so `Cargo.lock` follows. The script does this in a temporary worktree from `origin/dev`, removed at the end.
2. **Changelog.** In `CHANGELOG.md`, rename `[Unreleased]` to `[X.Y.Z] - YYYY-MM-DD`, start a new empty `[Unreleased]`, and fix the compare links at the bottom.
3. **Pull request into `dev`** with the version and the changelog, title `chore(app): set the version to X.Y.Z`, once `zsh scripts/check.sh` prints "All checks passed.". Squash and merge it.
4. **Release pull request** from `dev` into `main`, title `release: vX.Y.Z`, listing what changed (the script puts the version's section of `CHANGELOG.md` in its body). Merge it with **Create a merge commit** (not squash).
5. **Tag** the merge commit on `main`: `git switch main && git pull && git tag vX.Y.Z && git push origin vX.Y.Z`.
6. **Licence service**, before the build, so it knows anything the new app sells: in `licence-worker` (the folder next to this repository, or `LECTERN_SERVICE_DIR`), clean and on `main`, `git pull`, `npm ci`, `npm test` (which includes the contract check), then `npx wrangler deploy`. Then `POST https://licence.lecternstudy.com/admin/overview` without a token must answer 401. `release.sh prepare X.Y.Z --no-service` skips this step, and it is skipped when the folder is missing.
7. **Build on GitHub, then sign, notarize and check** from `main`, in one step:

   ```sh
   zsh scripts/release-macos.sh
   ```

   It installs the locked npm dependencies (`npm ci`, for Tauri's update signer), then takes the app from the successful **macOS universal build** run of exactly the commit checked out (clean, on a branch, pushed). With no such run it starts one on that branch, with the identity below as `identity`, and waits for it (about half an hour); a failed run stops the script with the command that shows its log. It refuses a run whose commit is not the one checked out, and an app built without that identity (it would refuse every update), printing the command that starts a new run. The app comes from the run's `Lectern.app.zip`. Its version is the one in `app/src-tauri/tauri.conf.json`.

   Then it signs the app here, inside out (`node app/sidecars/build.mjs sign`): each program and library in yt-dlp's folder (`Contents/Resources/yt-dlp`), each single-file tool, then the app, with the hardened runtime and a secure timestamp, by the one Developer ID Application certificate in the keychain (or `LECTERN_SIGN_IDENTITY`). The tools and the app get `app/src-tauri/Entitlements.plist`, which is empty: library validation stays on everywhere, and the ad hoc build's one exception (yt-dlp's program, signed there with library validation off because an ad hoc signature has no team) is signed again without it. It puts the signed app in place of the unsigned one in the run's DMG (Tauri's volume icon and Applications link; the runner cannot script Finder, so the window has no set layout), as `bundle/dmg/Lectern_mac_universal.dmg`. Then it signs the DMG, has Apple notarize it (the app inside too) with the `lectern-notary` Keychain profile, staples the ticket, and checks the DMG, the app and each bundled tool as a tester's Mac would, including each program and library in yt-dlp's folder, and that none has library validation off. No password is typed. If Apple refuses, it prints the command that shows Apple's log. `--no-build` notarizes and checks the DMG already made.

   Without a Developer ID certificate, `npm run dmg` in `app/` still builds a DMG signed ad hoc, for this Mac's architecture only, which cannot be notarized: testers then need System Settings > Privacy & Security > Open Anyway.

   Then **Windows**: `release.sh` takes `Lectern_windows_setup.exe` and its `.sig` from the newest successful [Windows build](#windows-build) run of the same commit (main's, tagged) named "Windows build" (the workflow's name for a release build; a bench or update test run on that commit is passed over), starting one on `main` and waiting for it (about an hour) if there is none, with `gh run download <run id> -R Lectern-HQ/lectern -n lectern-windows-installer`. It refuses a run without the `.sig` (a bench run) and a signature not bound to X.Y.Z, and adds the installer to `latest.json` as `windows-x86_64` (`node scripts/release-version.mjs add-windows`), next to the Mac archive. Both files go in `app/src-tauri/target/release/bundle/updates`.
8. **Open it like a tester would.** Put the quarantine flag on a copy of the DMG (as a download from the browser does: `xattr -w com.apple.quarantine "0081;<time in hex>;Safari;" <copy>`), open it, drag Lectern to Applications, and open it: it must open with no warning. Check what changed in this version. Transcribe one real lecture with the installed app. On a PC, install `Lectern_windows_setup.exe` (More info, then Run anyway), open Lectern and transcribe one lecture too.
9. **Publish** with `zsh scripts/publish-update.sh X.Y.Z` (see Updates below): the DMG, the Windows installer and the update go to a release of the website's repository, and the app's update feed names the new version. It checks first that the website's folder is clean and on `main`, and pulls it. Then `https://lecternstudy.com/updates/latest.json` must name X.Y.Z with the local DMG's SHA-256 as `dmg_sha256` and the installer's signature under `windows-x86_64`, and its `dmg_url` and the installer's `url` must answer 200.

## Updates

Lectern checks a feed for a newer version each time it opens, and installs one when the user presses Install and restart. The update must be signed with Lectern's update key, which only the release manager has.

On macOS the app installs an update itself, not with the updater plugin's install. After the plugin's download has checked the archive's signature, the app unpacks it into a staging folder next to itself, checks the unpacked app's code signature, and swaps it in at once; if anything fails, the installed app stays as it was. The unpacked app must be Lectern (`identifier` in `tauri.conf.json`) signed with a Developer ID Application certificate of the team in `LECTERN_SIGN_IDENTITY` when the running build was made. `scripts/release-macos.sh` refuses an identity that does not end with `(<TEAMID>)`, sets that variable for the build so a release knows its team, and checks the built app against the same requirement with `codesign -R`. A build made without it (ad hoc) refuses to install updates and asks for the DMG. If the account using Lectern cannot replace the app by itself (for example an administrator installed it and a standard account uses it), the app never asks for an administrator's password: it asks the user to download the DMG and drag Lectern to Applications.

**Once:**

1. Make the key, kept out of the repository and backed up in a password manager:

   ```sh
   npx tauri signer generate -w ~/.tauri/lectern-updater.key
   ```

   Keep a copy of the key file and its password in the password manager. A lost key means the installed copies can never be updated again: their users must download the app anew.

2. The public key (the contents of `~/.tauri/lectern-updater.key.pub`) is in `app/src-tauri/tauri.conf.json`, under `plugins.updater.pubkey`, with the feed's address `https://lecternstudy.com/updates/latest.json`. Only a new key needs this step again. While the key is empty, the app never checks for updates.

3. The website is served by GitHub Pages from `Lectern-HQ/Lectern_web`, which must be public (Pages on a free organisation plan). Its releases hold the update archives and the DMG; `latest.json` is a file of the website, at `public/updates/latest.json`. Everything there can be downloaded by anyone.

A copy built without the key never updates itself: its users install the next version by hand.

**For each version**, run `zsh scripts/release-macos.sh` as above. When the update key is at `~/.tauri/lectern-updater.key` (or `LECTERN_UPDATE_KEY`), it reads the key's password from the login Keychain item `lectern-updater-key` (or asks for it once) into the script only. The macOS build on GitHub never has the key; the Windows build has it as two repository secrets, given only to its signing step ([Windows build](#windows-build)). `npm ci` and the app's signing run without the key or its password (`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PATH`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` and their older `TAURI_PRIVATE_KEY*` names are removed from their environment, even if your shell sets them). This does not stop code running as your user from reading the key file itself (still encrypted with the password) or changing `app/node_modules`, where the signing tool lives. After the app is signed, the script packs it into `bundle/macos/Lectern.app.tar.gz` and signs it on its own with `tauri signer sign --app-version <version>`, the only step given the key and its password; a wrong password stops the script there, before notarization. The app refuses an update whose signature lacks `version:<X.Y.Z>` for the version the feed announces (`requireSignedVersion`), so every release must be signed with `--app-version`; `scripts/latest-json.mjs` stops the script if the signature does not name the version. It then writes, in `app/src-tauri/target/release/bundle/updates`, the archive as `Lectern_mac_universal.app.tar.gz` and `latest.json` with that version's section of `CHANGELOG.md` as notes, the DMG's SHA-256 as `dmg_sha256` and its link in the same release as `dmg_url` (the website's download button), and checks the app inside the archive. The one universal archive is listed twice, the same entry under `darwin-aarch64` and `darwin-x86_64`: installed copies up to 0.4.1 look for `darwin-aarch64`, Intel Macs for `darwin-x86_64`, and the website reads `dmg_url` and `dmg_sha256` of `darwin-aarch64`. `release.sh` refuses a feed that does not offer the same archive to both. The SHA-256 is taken after notarization, since stapling the ticket changes the DMG; the website's download page shows it next to the link. After step 8 (open it like a tester would), publish the update (`release.sh publish` does this):

```sh
zsh scripts/publish-update.sh <version>
```

It first checks that `latest.json` has a `dmg_url`, that its `dmg_sha256` equals `shasum -a 256` of the DMG it will upload, and that it offers the Windows installer with the `.sig` taken with it, and stops if not. Then it makes the release `v<version>` of `Lectern-HQ/Lectern_web` with the archive, the DMG and `Lectern_windows_setup.exe`, checks that the three are at the links `latest.json` gives, then copies `latest.json`, `CHANGELOG.md`, `app/shared/plans.json` (as `src/content/app-plans.json`, without the payment links, which the website keeps behind its own switch) and `app/shared/languages.json` (as `src/content/app-languages.json`) into the website (the folder next to this repository, or `LECTERN_SITE_DIR`, clean and on `main`) and builds it there (`npm ci`, then `npm run build`). If a step fails, it puts the website's files back and stops, so a feed the site cannot build never reaches `main`. Otherwise it commits them and pushes, which deploys the site. It waits until the feed names the version. The release comes first, since `latest.json` links to the archive in it. Run again after a failure, it keeps a release already made, but only if that release's DMG has the same SHA-256 as the DMG built here (GitHub's digest of the asset, or a download of it); otherwise it stops. A release kept without the installer stops at the link check, which prints the `gh release upload` command that adds it.

`latest.json` looks like this:

```json
{
  "version": "0.5.0",
  "notes": "<this version's section of CHANGELOG.md>",
  "pub_date": "2026-11-01T12:00:00Z",
  "platforms": {
    "darwin-aarch64": {
      "url": "https://github.com/Lectern-HQ/Lectern_web/releases/download/v0.5.0/Lectern_mac_universal.app.tar.gz",
      "signature": "<contents of Lectern.app.tar.gz.sig>",
      "dmg_sha256": "<SHA-256 of Lectern_mac_universal.dmg, 64 lower-case hex digits>",
      "dmg_url": "https://github.com/Lectern-HQ/Lectern_web/releases/download/v0.5.0/Lectern_mac_universal.dmg"
    },
    "darwin-x86_64": {
      "url": "<the same as darwin-aarch64>",
      "signature": "<the same as darwin-aarch64>",
      "dmg_sha256": "<the same as darwin-aarch64>",
      "dmg_url": "<the same as darwin-aarch64>"
    },
    "windows-x86_64": {
      "url": "https://github.com/Lectern-HQ/Lectern_web/releases/download/v0.5.0/Lectern_windows_setup.exe",
      "signature": "<contents of Lectern_windows_setup.exe.sig>"
    }
  }
}
```

Installed copies on Windows look for `windows-x86_64` and run the installer they download. The website reads only `darwin-aarch64`.

**Check the download.** The SHA-256 of a DMG, the one built or one downloaded from the website, must equal the value the download page shows (the `dmg_sha256` of the published `latest.json`):

```sh
shasum -a 256 Lectern_mac_universal.dmg
```

The update request carries nothing that identifies the user: only the plugin's name and version as its user agent.

## Not automated yet

- Notarizing in CI: dropped for now (#51). GitHub builds the universal app, unsigned; `scripts/release-macos.sh` signs and notarizes it on the release manager's Mac.
- Publishing a version: `scripts/release.sh publish` is run by hand, after the tester's check of the build.
