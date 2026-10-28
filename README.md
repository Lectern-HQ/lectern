# Lectern

A desktop app that turns a university lecture recording you can already watch into a timestamped transcript, entirely on your computer.

Paste the lecture's link. Lectern uses the login of the browser you watch lectures in, downloads the recording, transcribes it with Whisper, skips the break, and saves `.txt`, `.srt`, `.vtt` and `.json` files to `~/Documents/Lectern Transcripts` (or the folder chosen in Settings). You can also drop a `cookies.txt` file on the window instead of using a browser's login.

Only use Lectern on recordings you are allowed to download, for your own study. Lectern cannot check whether your teacher allows a download. Before the first download from a site it asks whether you have the teacher's permission, remembers your answer for that site, and downloads nothing if you say no. After that it does not ask again for that site, so transcribe only recordings your teacher allows: on UNIGE's Mediaserver, a recording you may download shows a Télécharger button under the video ([decision 11](docs/decisions/0011-teacher-permission-per-site.md)).

Status: in development, version 0.1.0 is with beta testers. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## What stays on your computer

Everything about your lectures: the cookies, the browser's key, the recording, the audio and the transcript. There are no accounts and no Lectern server. Lectern reads only the cookies for the lecture's site, keeps them on disk only for one download, and empties its work folder after each job. The network is used for the download itself (with your own session) and, on the first run, for the speech models, whose checksums are verified. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#what-stays-on-the-computer-and-what-is-sent).

## Supported computers

- macOS 13 Ventura or later, on Apple Silicon.
- Windows 10 and 11 (x64) are planned, not available yet.
- No Intel Macs and no Windows on ARM ([decision 9](docs/decisions/0009-supported-computers.md)).

Lectern works with any lecture platform whose player yt-dlp can read with your login. It has been tested on the University of Geneva's media server.

## Installing a test build

Beta builds are not signed with a Developer ID yet, so macOS refuses them the first time:

1. Open the DMG and drag Lectern to Applications.
2. Open Lectern. macOS refuses it.
3. Open System Settings > Privacy & Security and choose Open Anyway.
4. Open Lectern again.
5. On the first download, allow Lectern to use the browser's "Safe Storage" key in the Keychain.

## For developers

The app lives in `app/`: Tauri 2, with the interface in React and TypeScript (`app/src`) and every tool run from Rust (`app/src-tauri`). The window only draws what Rust sends ([decision 2](docs/decisions/0002-tools-run-from-rust.md)). Browser cookies are read by [lectern-cookie-reader](https://github.com/Lectern-HQ/lectern-cookie-reader), an open source Rust library pinned in `app/src-tauri/Cargo.toml`.

### Needs

- Node 20 or newer, Rust (stable), and Xcode's command line tools.
- To run the app from source: `yt-dlp`, `ffmpeg` and `whisper-cli` (whisper.cpp) on your `PATH`. Development builds look there; release builds use only the copies bundled with the app.
- To build a DMG: `gnupg` and `cmake`, for building the bundled tools.

### Run and test

```sh
cd app
npm install
npm run tauri dev      # opens the app with live reload
npm test               # interface tests (Vitest, React Testing Library)
npm run coverage       # the same with line coverage (fails below 90%)
npm run check          # type check
npm run build          # type check and build the interface
npm run dmg            # build the bundled tools, then the app and its DMG
```

On the first run the app downloads its speech models (about 1.6 GB). To use models you already have, set `LECTERN_MODELS_DIR` to their folder before `npm run tauri dev`.

In `app/src-tauri`:

```sh
cargo fmt
cargo clippy --all-targets -- -D warnings
cargo test
```

Some tests run the real tools and are skipped by default. Run them with:

```sh
LECTERN_WHISPER=<path to whisper-cli> LECTERN_MODELS_DIR=<folder with the models> \
cargo test -- --ignored
```

Add `LECTERN_FFMPEG=<path to ffmpeg>` to give yt-dlp a specific ffmpeg, for example the bundled one in `app/src-tauri/binaries/`.

Before a pull request, run every check with `zsh scripts/check.sh`: type check, interface tests with coverage (including the rules on doc comments, function size and duplicated code), build, format, clippy and the Rust tests. To have git run it before each push:

```sh
git config core.hooksPath .githooks
```

Copied code fails the tests, but the same behaviour written a different way does not, so before a pull request also read `python3 scripts/functions.py` (every function with its description, sorted, or only those with the words given) and merge any two that do one job.

CI does not run on its own for this repository; [.github/workflows/ci.yml](.github/workflows/ci.yml) can be started by hand.

### Bundled tools

`npm run dmg` first runs `app/sidecars/build.mjs`, which builds or downloads the tools pinned in `app/sidecars/tools.json` into `app/src-tauri/binaries/` (not committed): yt-dlp (checksum and signature verified), a minimal LGPL ffmpeg and whisper.cpp, built from pinned commits. Their licences are bundled with the app.

### Documents

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the parts, one job step by step, and where each part lives.
- [docs/decisions](docs/decisions/README.md): why the main choices were made.
- [docs/RELEASING.md](docs/RELEASING.md): how a version is signed, notarized and published.
- [app/shared/README.md](app/shared/README.md): the lists shared by Rust and the interface.
- [spikes/whisper-engine/README.md](spikes/whisper-engine/README.md): how the speech engine was chosen.

## Licence

Lectern is closed source. The cookie reader it uses is open source under the Apache-2.0 licence. The bundled tools keep their own licences.
