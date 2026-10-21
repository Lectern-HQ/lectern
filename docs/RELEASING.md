# Releasing the app

How a version of Lectern goes from `dev` to a DMG people can open. macOS only for now; Windows comes with Sprint 6.

## What is needed once

- An Apple Developer account (Lectern's team), with a **Developer ID Application** certificate in the keychain of the Mac that builds. Its name is the signing identity, for example `Developer ID Application: <Name> (<TEAMID>)`.
- For notarization, a Keychain profile named `lectern-notary`, made once with an app-specific password of the Apple ID (kept in a password manager, never in the repository or the shell history):

  ```sh
  xcrun notarytool store-credentials lectern-notary --apple-id <Apple ID> --team-id <TEAMID>
  ```
- `gnupg`, `cmake` and Xcode's command line tools, for building the bundled tools (`app/sidecars/build.mjs`).

## Steps

1. **Version.** Choose the number (semantic versioning). Set it in `app/package.json`, `app/src-tauri/tauri.conf.json` and `app/src-tauri/Cargo.toml`, then run `cargo check` in `app/src-tauri` so `Cargo.lock` follows.
2. **Changelog.** In `CHANGELOG.md`, rename `[Unreleased]` to `[X.Y.Z] - YYYY-MM-DD`, start a new empty `[Unreleased]`, and fix the compare links at the bottom.
3. **Pull request into `dev`** with the version and the changelog, title `chore(app): set the version to X.Y.Z`. Merge after the checks pass.
4. **Release pull request** from `dev` into `main`, title `release: vX.Y.Z`, listing what changed. Merge it with **Create a merge commit** (not squash).
5. **Tag** the merge commit on `main`: `git switch main && git pull && git tag vX.Y.Z && git push origin vX.Y.Z`.
6. **Build, sign, notarize and check** from `main`, in one step:

   ```sh
   zsh scripts/release-macos.sh
   ```

   It builds the pinned tools (`app/sidecars/tools.json`) and the app, signed with the hardened runtime and `app/src-tauri/Entitlements.plist` by the one Developer ID Application certificate in the keychain (or `LECTERN_SIGN_IDENTITY`). Then it signs the DMG, has Apple notarize it (the app inside too) with the `lectern-notary` Keychain profile, staples the ticket, and checks the DMG, the app and each bundled tool as a tester's Mac would. No password is typed. If Apple refuses, it prints the command that shows Apple's log. `--no-build` notarizes and checks the DMG already built.

   Without a Developer ID certificate, `npm run dmg` in `app/` still builds a DMG signed ad hoc, which cannot be notarized: testers then need System Settings > Privacy & Security > Open Anyway.
7. **Open it like a tester would.** Put the quarantine flag on a copy of the DMG (as a download from the browser does), open it, drag Lectern to Applications, and open it: it must open with no warning. Transcribe one real lecture with the installed app.
8. **Publish** the DMG where testers or buyers download it, with the changelog's section for this version.

## Updates

Lectern checks a feed for a newer version each time it opens, and installs one when the user presses Install and restart. The update must be signed with Lectern's update key, which only the release manager has.

**Once:**

1. Make the key, kept out of the repository and backed up in a password manager:

   ```sh
   npx tauri signer generate -w ~/.tauri/lectern-updater.key
   ```

2. Put the public key (the contents of `~/.tauri/lectern-updater.key.pub`) and the feed's address in `app/src-tauri/tauri.conf.json`, under `plugins.updater`:

   ```json
   "updater": {
     "pubkey": "<contents of lectern-updater.key.pub>",
     "endpoints": ["https://<website>/updates/latest.json"]
   }
   ```

   While either is empty, the app never checks for updates.

**For each version**, build with the key so the build also makes `Lectern.app.tar.gz` and its `.sig`:

```sh
TAURI_SIGNING_PRIVATE_KEY="$(cat ~/.tauri/lectern-updater.key)" \
TAURI_SIGNING_PRIVATE_KEY_PASSWORD=<key password> \
zsh scripts/release-macos.sh
```

Then publish the archive and `latest.json` at the feed's address. `latest.json` names the version, the notes and, for each platform, the archive's link and the text of its `.sig`:

```json
{
  "version": "0.2.0",
  "notes": "<this version's section of CHANGELOG.md>",
  "pub_date": "2026-11-01T12:00:00Z",
  "platforms": {
    "darwin-aarch64": {
      "url": "https://<website>/updates/Lectern_0.2.0_aarch64.app.tar.gz",
      "signature": "<contents of Lectern.app.tar.gz.sig>"
    }
  }
}
```

The update request carries nothing that identifies the user: only the plugin's name and version as its user agent.

## Not automated yet

- Building and notarizing in CI: dropped for now (#51); `scripts/release-macos.sh` does it on the release manager's Mac.
- The update feed's address: it waits for the website. Until then `plugins.updater` is empty and the app never checks.
