# Releasing the app

How a version of Lectern goes from `dev` to a DMG people can open. macOS only for now; Windows comes with Sprint 6.

## What is needed once

- An Apple Developer account (Lectern's team), with a **Developer ID Application** certificate in the keychain of the Mac that builds. Its name is the signing identity, for example `Developer ID Application: <Name> (<TEAMID>)`.
- For notarization, either an app-specific password for the Apple ID (`APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`) or an App Store Connect API key (`APPLE_API_KEY`, `APPLE_API_ISSUER`, `APPLE_API_KEY_PATH`). Keep them in the keychain or a password manager, never in the repository or the shell history.
- `gnupg`, `cmake` and Xcode's command line tools, for building the bundled tools (`app/sidecars/build.mjs`).

## Steps

1. **Version.** Choose the number (semantic versioning). Set it in `app/package.json`, `app/src-tauri/tauri.conf.json` and `app/src-tauri/Cargo.toml`, then run `cargo check` in `app/src-tauri` so `Cargo.lock` follows.
2. **Changelog.** In `CHANGELOG.md`, rename `[Unreleased]` to `[X.Y.Z] - YYYY-MM-DD`, start a new empty `[Unreleased]`, and fix the compare links at the bottom.
3. **Pull request into `dev`** with the version and the changelog, title `chore(app): set the version to X.Y.Z`. Merge after the checks pass.
4. **Release pull request** from `dev` into `main`, title `release: vX.Y.Z`, listing what changed. Merge it with **Create a merge commit** (not squash).
5. **Tag** the merge commit on `main`: `git switch main && git pull && git tag vX.Y.Z && git push origin vX.Y.Z`.
6. **Build, sign and notarize** from `main`, in `app/`:

   ```sh
   LECTERN_SIGN_IDENTITY="Developer ID Application: <Name> (<TEAMID>)" \
   APPLE_ID=<apple id> APPLE_PASSWORD=<app-specific password> APPLE_TEAM_ID=<TEAMID> \
   npm run dmg
   ```

   `npm run dmg` builds the pinned tools (`app/sidecars/tools.json`), then Tauri signs the app and every tool with the hardened runtime and `app/src-tauri/Entitlements.plist`, notarizes the app and staples the ticket. Without `LECTERN_SIGN_IDENTITY` the build is signed ad hoc and cannot be notarized: testers then need System Settings > Privacy & Security > Open Anyway.
7. **Notarize the DMG too**, so the download itself passes Gatekeeper:

   ```sh
   xcrun notarytool submit src-tauri/target/release/bundle/dmg/Lectern_X.Y.Z_aarch64.dmg \
     --apple-id <apple id> --password <app-specific password> --team-id <TEAMID> --wait
   xcrun stapler staple src-tauri/target/release/bundle/dmg/Lectern_X.Y.Z_aarch64.dmg
   ```

8. **Check it like a tester would.** Put the quarantine flag on a copy of the DMG (as a download from the browser does), open it, drag Lectern to Applications, and open it: it must open with no warning. Then:

   ```sh
   spctl -a -vv -t exec /Applications/Lectern.app      # accepted, source=Notarized Developer ID
   xcrun stapler validate /Applications/Lectern.app
   codesign --verify --deep --strict /Applications/Lectern.app
   ```

   Transcribe one real lecture with the installed app.
9. **Publish** the DMG where testers or buyers download it, with the changelog's section for this version.

## Not automated yet

- Building and notarizing in CI (#51): it needs the certificate and the notarization secrets in GitHub, so it waits for the Apple Developer account.
- The update feed for automatic updates (#15).
