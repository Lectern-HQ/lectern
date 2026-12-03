# Releasing the app

How a version of Lectern goes from `dev` to a DMG people can open. macOS only for now; Windows comes with Sprint 6.

## Windows test build

There is no Windows release yet: no signing (#59) and no update feed. For testing, the **Windows build** workflow (`.github/workflows/windows-build.yml`, started by hand: `gh workflow run windows-build.yml -R Lectern-HQ/lectern --ref <branch>`) runs `app/sidecars/build.mjs` on Windows x64 and builds the unsigned NSIS installer. It builds the same pinned tools as on macOS (`windows` blocks in `app/sidecars/tools.json`): yt-dlp's `yt-dlp_win.zip` folder build from the same signed release, ffmpeg and whisper.cpp from the same commits with MinGW from the runner's MSYS2, linked statically (whisper.cpp for the CPU only, which needs AVX2). The run keeps two artifacts: the installer, `Lectern_windows_setup.exe` (no version in its name, so a download link can stay the same; the version belongs in the release's tag), in `lectern-windows-installer`, and the tools in `windows-tools`. No update files are made: the build has no update key. Download an artifact from the run's page, or with `gh run download <run id> -R Lectern-HQ/lectern -n lectern-windows-installer`. Windows warns before opening an unsigned installer: More info, then Run anyway.

## What is needed once

- An Apple Developer account (Lectern's team), with a **Developer ID Application** certificate in the keychain of the Mac that builds. Its name is the signing identity, for example `Developer ID Application: <Name> (<TEAMID>)`.
- For notarization, a Keychain profile named `lectern-notary`, made once with an app-specific password of the Apple ID (kept in a password manager, never in the repository or the shell history):

  ```sh
  xcrun notarytool store-credentials lectern-notary --apple-id <Apple ID> --team-id <TEAMID>
  ```
- `gnupg`, `cmake` and Xcode's command line tools, for building the bundled tools (`app/sidecars/build.mjs`).

## Steps

Two commands, with the tester's check between them, run in the main checkout (the folder next to `Lectern_web` and `licence-worker`):

```sh
zsh scripts/release.sh prepare X.Y.Z
zsh scripts/release.sh publish X.Y.Z
```

`prepare` refuses to start unless X.Y.Z is a version newer than the one on `dev`, the checkout has no changes, `gh` is logged in and the `[Unreleased]` section of `CHANGELOG.md` on `dev` is not empty. Then it does steps 1 to 7 below, printing each one, and for step 8 makes a copy of the DMG flagged as downloaded and prints its path, its SHA-256, what to check with it and the `publish` command. `publish` requires the tag and the DMG, does step 9 and checks the live feed. Run again after a failure, a command skips the steps already done: the version pull request merged (`dev` is at X.Y.Z), the release merged (`main` is at X.Y.Z), the tag on GitHub, the DMG built for X.Y.Z (its `latest.json` names the version and the DMG's SHA-256). The file edits of steps 1 and 2 are in `scripts/release-version.mjs`, tested with the rest of the scripts by `scripts/check.sh`.

What the commands do, which is also how to release by hand:

1. **Version.** Choose the number (semantic versioning). Set it in `app/package.json` (and its two lines in `app/package-lock.json`), `app/src-tauri/tauri.conf.json` and `app/src-tauri/Cargo.toml`, then run `cargo check` in `app/src-tauri` so `Cargo.lock` follows. The script does this in a temporary worktree from `origin/dev`, removed at the end.
2. **Changelog.** In `CHANGELOG.md`, rename `[Unreleased]` to `[X.Y.Z] - YYYY-MM-DD`, start a new empty `[Unreleased]`, and fix the compare links at the bottom.
3. **Pull request into `dev`** with the version and the changelog, title `chore(app): set the version to X.Y.Z`, once `zsh scripts/check.sh` prints "All checks passed.". Squash and merge it.
4. **Release pull request** from `dev` into `main`, title `release: vX.Y.Z`, listing what changed (the script puts the version's section of `CHANGELOG.md` in its body). Merge it with **Create a merge commit** (not squash).
5. **Tag** the merge commit on `main`: `git switch main && git pull && git tag vX.Y.Z && git push origin vX.Y.Z`.
6. **Licence service**, before the build, so it knows anything the new app sells: in `licence-worker` (the folder next to this repository, or `LECTERN_SERVICE_DIR`), clean and on `main`, `git pull`, `npm ci`, `npm test` (which includes the contract check), then `npx wrangler deploy`. Then `POST https://licence.lecternstudy.com/admin/overview` without a token must answer 401. `release.sh prepare X.Y.Z --no-service` skips this step, and it is skipped when the folder is missing.
7. **Build, sign, notarize and check** from `main`, in one step:

   ```sh
   zsh scripts/release-macos.sh
   ```

   It installs the locked npm dependencies (`npm ci`), then builds the pinned tools (`app/sidecars/tools.json`) and the app with the locked Rust dependencies (`cargo --locked`), signed with the hardened runtime by the one Developer ID Application certificate in the keychain (or `LECTERN_SIGN_IDENTITY`). No program gets an entitlement (`app/src-tauri/Entitlements.plist` is empty), so library validation stays on everywhere. yt-dlp is the release's folder build, in `Contents/Resources/yt-dlp`: `app/sidecars/build.mjs` signs each program and library in it with the same certificate. A build without a certificate (ad hoc, for a local test) is the one exception: there yt-dlp's program is signed with library validation off, because an ad hoc signature has no team and macOS would refuse yt-dlp's own libraries. The release script fails on such a build. Then it signs the DMG, has Apple notarize it (the app inside too) with the `lectern-notary` Keychain profile, staples the ticket, and checks the DMG, the app and each bundled tool as a tester's Mac would, including each program and library in yt-dlp's folder, and that none has library validation off. No password is typed. If Apple refuses, it prints the command that shows Apple's log. `--no-build` notarizes and checks the DMG already built.

   Without a Developer ID certificate, `npm run dmg` in `app/` still builds a DMG signed ad hoc, which cannot be notarized: testers then need System Settings > Privacy & Security > Open Anyway.
8. **Open it like a tester would.** Put the quarantine flag on a copy of the DMG (as a download from the browser does: `xattr -w com.apple.quarantine "0081;<time in hex>;Safari;" <copy>`), open it, drag Lectern to Applications, and open it: it must open with no warning. Check what changed in this version. Transcribe one real lecture with the installed app.
9. **Publish** with `zsh scripts/publish-update.sh X.Y.Z` (see Updates below): the DMG and the update go to a release of the website's repository, and the app's update feed names the new version. It checks first that the website's folder is clean and on `main`, and pulls it. Then `https://lecternstudy.com/updates/latest.json` must name X.Y.Z with the local DMG's SHA-256 as `dmg_sha256`, and its `dmg_url` must answer 200.

## Updates

Lectern checks a feed for a newer version each time it opens, and installs one when the user presses Install and restart. The update must be signed with Lectern's update key, which only the release manager has.

On macOS the app installs an update itself, not with the updater plugin's install. After the plugin's download has checked the archive's signature, the app unpacks it into a staging folder next to itself, checks the unpacked app's code signature, and swaps it in at once; if anything fails, the installed app stays as it was. The unpacked app must be Lectern (`identifier` in `tauri.conf.json`) signed with a Developer ID Application certificate of the team in `LECTERN_SIGN_IDENTITY` when the running build was made. `scripts/release-macos.sh` refuses an identity that does not end with `(<TEAMID>)`, sets that variable for the build so a release knows its team, and checks the built app against the same requirement with `codesign -R`. A build made without it (ad hoc) refuses to install updates and asks for the DMG. If the account using Lectern cannot replace the app by itself (for example an administrator installed it and a standard account uses it), the app never asks for an administrator's password: it asks the user to download the DMG and drag Lectern to Applications.

**Once:**

1. Make the key, kept out of the repository and backed up in a password manager:

   ```sh
   npx tauri signer generate -w ~/.tauri/lectern-updater.key
   ```

   Keep a copy of the key file and its password in the password manager. A lost key means the installed copies can never be updated again: their users must download the app anew.

2. Put the public key (the contents of `~/.tauri/lectern-updater.key.pub`) in `app/src-tauri/tauri.conf.json`, under `plugins.updater.pubkey`. The feed's address is already there: `https://lecternstudy.com/updates/latest.json`. While either is empty, the app never checks for updates.

3. The website is served by GitHub Pages from `Lectern-HQ/Lectern_web`, which must be public (Pages on a free organisation plan). Its releases hold the update archives and the DMG; `latest.json` is a file of the website, at `public/updates/latest.json`. Everything there can be downloaded by anyone.

A copy built without the key never updates itself: its users install the next version by hand.

**For each version**, run `zsh scripts/release-macos.sh` as above. When the update key is at `~/.tauri/lectern-updater.key` (or `LECTERN_UPDATE_KEY`), it reads the key's password from the login Keychain item `lectern-updater-key` (or asks for it once) into the script only, never into the build's environment. The build runs without the key or its password (`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PATH`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` and their older `TAURI_PRIVATE_KEY*` names are removed from its environment, even if your shell sets them), so no build step (npm install scripts, the tools' builds, cargo build scripts) can read them from there. This does not stop build code running as your user from reading the key file itself (still encrypted with the password) or changing `app/node_modules`, where the signing tool lives. After the build, the script packs the app into `bundle/macos/Lectern.app.tar.gz` and signs it on its own with `tauri signer sign --app-version <version>`, the only step given the key and its password; a wrong password stops the script there, before notarization. The app refuses an update whose signature lacks `version:<X.Y.Z>` for the version the feed announces (`requireSignedVersion`), so every release must be signed with `--app-version`; `scripts/latest-json.mjs` stops the script if the signature does not name the version. It then writes, in `app/src-tauri/target/release/bundle/updates`, the archive named for the version and `latest.json` with that version's section of `CHANGELOG.md` as notes, the DMG's SHA-256 as `dmg_sha256` and its link in the same release as `dmg_url` (the website's download button), and checks the app inside the archive. The SHA-256 is taken after notarization, since stapling the ticket changes the DMG; the website's download page shows it next to the link. After step 8 (open it like a tester would), publish the update (`release.sh publish` does this):

```sh
zsh scripts/publish-update.sh <version>
```

It first checks that `latest.json` has a `dmg_url` and that its `dmg_sha256` equals `shasum -a 256` of the DMG it will upload, and stops if not. Then it makes the release `v<version>` of `Lectern-HQ/Lectern_web` with the archive and the DMG, checks that the archive and the DMG are at the links `latest.json` gives, then copies `latest.json`, `CHANGELOG.md`, `app/shared/plans.json` (as `src/content/app-plans.json`, without the payment links, which the website keeps behind its own switch) and `app/shared/languages.json` (as `src/content/app-languages.json`) into the website (the folder next to this repository, or `LECTERN_SITE_DIR`, clean and on `main`) and builds it there (`npm ci`, then `npm run build`). If a step fails, it puts the website's files back and stops, so a feed the site cannot build never reaches `main`. Otherwise it commits them and pushes, which deploys the site. It waits until the feed names the version. The release comes first, since `latest.json` links to the archive in it. Run again after a failure, it keeps a release already made, but only if that release's DMG has the same SHA-256 as the DMG built here (GitHub's digest of the asset, or a download of it); otherwise it stops.

`latest.json` looks like this:

```json
{
  "version": "0.2.0",
  "notes": "<this version's section of CHANGELOG.md>",
  "pub_date": "2026-11-01T12:00:00Z",
  "platforms": {
    "darwin-aarch64": {
      "url": "https://github.com/Lectern-HQ/Lectern_web/releases/download/v0.2.0/Lectern_0.2.0_aarch64.app.tar.gz",
      "signature": "<contents of Lectern.app.tar.gz.sig>",
      "dmg_sha256": "<SHA-256 of Lectern_0.2.0_aarch64.dmg, 64 lower-case hex digits>",
      "dmg_url": "https://github.com/Lectern-HQ/Lectern_web/releases/download/v0.2.0/Lectern_0.2.0_aarch64.dmg"
    }
  }
}
```

**Check the download.** The SHA-256 of a DMG, the one built or one downloaded from the website, must equal the value the download page shows (the `dmg_sha256` of the published `latest.json`):

```sh
shasum -a 256 Lectern_X.Y.Z_aarch64.dmg
```

The update request carries nothing that identifies the user: only the plugin's name and version as its user agent.

## Not automated yet

- Building and notarizing in CI: dropped for now (#51); `scripts/release-macos.sh` does it on the release manager's Mac.
- Publishing a version: `scripts/release.sh publish` is run by hand, after the tester's check of the build.
